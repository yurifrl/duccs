import { randomUUID } from "node:crypto"

import {
  type ConversationEntry,
  type DuckCallOutcome,
  type DuckCallRequest,
  type DuckInput,
  type DuckPort,
  type DuckSpec,
  type Engine,
  MAX_DUCK_CALL_DEPTH,
  CommandError,
  isEnabled,
  MODEL_DRIVER_ID,
  type HarnessPort,
  type TurnPort,
} from "@duck/contracts"

import type { WaitTable } from "../engine/waits"
import type { Logger } from "../log"
import { partText } from "./parts"
import { conversationFor } from "./resolve"
import type { DuckSession } from "./session"
import type { DuckRegistry } from "./registry"

/**
 * The two services a plugin cannot build for itself (§2, §5): calling another
 * duck, and admitting a driver's turn. Both go through the session, so a call is
 * queued, resolved and committed exactly like any other turn.
 */

export interface DuckPortsOptions {
  engine: Engine
  session: DuckSession
  waits: WaitTable
  log: Logger
  /** The room's roster, each spec parsed (§3). */
  roster(roomId: string): Promise<DuckSpec[]>
  authorizeConversation(roomId: string, duckId: string, logEpoch?: number): Promise<void>
  /** Duck spec registry for reading and saving (§3). */
  registry: DuckRegistry
  /** The channel agent's hand-off, which the core that runs the turns carries out (§4). */
  handOff: DuckPort["handOff"]
  explain: DuckPort["explain"]
}

export interface DuckPorts {
  ducks: DuckPort
  turns: TurnPort
  harness: HarnessPort
}

export function createDuckPorts(options: DuckPortsOptions): DuckPorts {
  const { engine, session, waits, log, registry } = options
  /** Each causality's chain of duck ids, keyed by the conversation that started it (§4). */
  const chains = new Map<string, string[]>()

  const ducks: DuckPort = {
    roster: options.roster,
    handOff: options.handOff,
    explain: options.explain,
    get: (id) => registry.get(id),

    async save(spec, expectedVersion) {
      await registry.save(spec, expectedVersion)
    },

    async call(request: DuckCallRequest): Promise<DuckCallOutcome> {
      const roster = await options.roster(request.roomId)
      const target = roster.find((spec) => spec.id === request.duckId)
      if (target === undefined) {
        return { kind: "refused", reason: `this room has no duck "${request.duckId}"` }
      }

      const chain = chains.get(request.conversationId) ?? []
      if (chain.includes(target.id)) {
        return { kind: "refused", reason: `"${target.name}" is already in this call chain` }
      }
      if (chain.length >= MAX_DUCK_CALL_DEPTH) {
        return { kind: "refused", reason: `duck calls run ${MAX_DUCK_CALL_DEPTH} deep at most` }
      }

      const conversationId = conversationFor(request.roomId, target.id)
      chains.set(conversationId, [...chain, target.id])
      void answerLater(request, target, conversationId)
      return { kind: "started", conversationId, name: target.name }
    },
  }

  const turns: TurnPort = {
    async suggest({ roomId, duckId, eventId, cause, logEpoch, protectedTurn }) {
      const authorize = async (spec: DuckSpec) => {
        if (!isEnabled(spec) || spec.blind || (spec.driver && spec.driver !== MODEL_DRIVER_ID)) {
          throw new CommandError("revoked", "This duck cannot receive automatic suggestions.")
        }
        await options.authorizeConversation(roomId, duckId, logEpoch)
      }
      try {
        const spec = await registry.get(duckId)
        if (!spec || !eventId || !cause || !engine.transient || protectedTurn.signal.aborted) {
          throw new CommandError("revoked", "This suggestion is unavailable.")
        }
        await authorize(spec)
        await protectedTurn.authorize(spec)
      } catch {
        protectedTurn.release()
        return "revoked"
      }
      // No message origin means no tools, even if a model tries to invent a call.
      const result = await session.run({
        roomId, duckId, logEpoch, protectedTurn, authorize,
        lane: { suggestion: cause },
        instruction: "Offer one concise suggestion about this failure. Do not quote private inputs.",
        ref: `suggest_${randomUUID()}`,
      })
      return result.stop ?? (result.parts.length ? "replied" : "silent")
    },

    async run(input: DuckInput): Promise<ConversationEntry[]> {
      const before = await lastEntryId(input.conversationId)
      await session.run({
        roomId: input.roomId,
        duckId: input.spec.id,
        instruction: input.instruction,
        digest: input.blind ? "" : input.digest,
        pictures: input.pictures,
        ref: `run_${randomUUID()}`,
      })
      return engine.reader.entries(
        input.conversationId,
        before === undefined ? {} : { after: before },
      )
    },
  }

  /** Runs the called duck's turn, then answers the caller's parked call with what it said (§5). */
  async function answerLater(
    request: DuckCallRequest,
    target: DuckSpec,
    conversationId: string,
  ): Promise<void> {
    // The called duck's failure is an answer too; a failure to deliver the answer is not, so the
    // two are kept apart and the wait is taken exactly once.
    let answer: string
    try {
      const report = await session.run({
        roomId: request.roomId,
        duckId: target.id,
        instruction: request.question,
        lane: "manual",
        authorize: () => options.authorizeConversation(request.roomId, target.id),
        digest: "",
        ref: `call_${randomUUID()}`,
      })
      const said = report.parts.map(partText).join("\n\n").trim()
      answer = report.stop ? `"${target.name}" could not answer (${report.stop})`
        : said === "" ? `"${target.name}" answered with nothing` : said
    } catch (error) {
      answer = `"${target.name}" failed: ${describe(error)}`
    }
    try {
      await signal(request, answer)
    } catch (error) {
      log.warn("ducks", "a called duck's answer could not be delivered", {
        conversationId: request.conversationId,
        duckId: request.duckId,
        error: describe(error),
      })
    } finally {
      chains.delete(conversationId)
    }
  }

  async function signal(request: DuckCallRequest, value: string): Promise<void> {
    const parked = waits.takeByKey(request.wait)
    if (parked === undefined) {
      log.warn("ducks", "a duck answered a call nobody is waiting on", {
        conversationId: request.conversationId,
        duckId: request.duckId,
      })
      return
    }
    // The engine takes a tool result, not bare text: the answer is the waiting call's output.
    if (parked.resolve !== undefined) parked.resolve({ output: value })
    else await engine.signal(parked.wait, { output: value })
  }

  async function lastEntryId(conversationId: string): Promise<string | undefined> {
    const entries = await engine.reader.entries(conversationId)
    return entries.at(-1)?.id
  }

  return { ducks, turns, harness: { open: (input) => session.open(input) } }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
