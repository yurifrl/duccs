import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"

import { ducc, REPO } from "./ducc.ts"

/** What a test file sets on the provider: who is in the channel, and the folder they work on. */
interface Config {
  /** What the test's channel is named after: `test-<name>-<time>`. */
  name: string
  /** The ducks in the test's channel, by id. */
  ducks: string[]
  /** A folder under the repository root. The run works on a copy of it. */
  workspace?: string
  /** The ducks a save in the folder wakes, by id. Every duck in the channel when left out. */
  wake?: string[]
  /** How long one step may take, in ms. */
  timeoutMs?: number
  /** How long the channel must stay quiet before a step counts as over, in ms. */
  settleMs?: number
}

/** A file edit a step makes in the copy, in place of sending a message. */
interface Change {
  file: string
  find: string
  replace: string
}

interface Message {
  id: string
  author: string
  parts: { type: string; text?: string }[]
}

interface Agent {
  roomId: string
  phase: string
  queue: string
}

/** One thing a duck did to write a message: a thought, or a tool call. */
interface Step {
  kind: string
  name?: string
  args?: string
}

/** The authors that are not ducks: the person, and the app's own lines such as an edit card. */
const NOT_DUCKS = new Set(["you", "system"])

const POLL_MS = 1000
/** How long the watcher gets to read a folder once, before anything in it counts as a change. */
const WATCH_BASELINE_MS = 3000
/** How long the app gets to post the edit card for a save. */
const CARD_MS = 30_000
/**
 * The tools that write a page into a tab. What they are given is content the chat does not show, so
 * the judge is shown it too; other calls, such as reading a file, are not something a duck said.
 */
const PAGE_WRITERS = new Set(["explain_write", "write_page", "canvas_create", "canvas_patch"])
/** How much of a written page the judge is shown, in characters of each call's arguments. */
const ARGS_SHOWN = 3000

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Drives the ducks of one test file. promptfoo calls `callApi` once per test, in order; all of
 * them share one channel and one copy of the workspace, so a later test sees the earlier ones.
 * What comes back is the text the ducks posted and, as metadata, which ducks answered and which
 * tools they used, for the assertions to read.
 */
export default class DuccProvider {
  private readonly config: Config
  private room: Promise<{ id: string; copy?: string }> | undefined

  constructor(options: { config: Config }) {
    this.config = options.config
  }

  id(): string {
    return `ducc:${this.config.ducks.join("+")}`
  }

  /** The channel and the copy, made the first time a step needs them. */
  private open(): Promise<{ id: string; copy?: string }> {
    this.room ??= (async () => {
      const stamp = new Date().toISOString().slice(5, 19).replace(/[-:T]/g, "")
      const room = await ducc<{ id: string }>("room.create", {
        name: `test-${this.config.name}-${stamp}`,
        duckIds: this.config.ducks,
      })
      if (this.config.workspace === undefined) return { id: room.id }
      const source = join(REPO, this.config.workspace)
      const copy = join(mkdtempSync(join(tmpdir(), "duck-test-")), basename(source))
      cpSync(source, copy, { recursive: true })
      // The copy goes when the run ends, however it ends; the channel stays to be read.
      process.once("exit", () => rmSync(join(copy, ".."), { recursive: true, force: true }))
      await this.share(room.id, copy)
      return { id: room.id, copy }
    })()
    return this.room
  }

  /**
   * Connects the folder to the channel, watches it and grants it to the ducks. A connected folder
   * alone is inert: without these a duck can neither read its files nor hear a save.
   */
  private async share(roomId: string, path: string): Promise<void> {
    const { id, root } = await ducc<{ id: string; root: string }>("workspace.open", { roomId, path })
    await ducc("workspace.change", { kind: "watch", id, roomId, path: root, enabled: true })
    const wake = this.config.wake ?? this.config.ducks
    // One at a time: each grant rewrites the same workspace record.
    for (const duckId of this.config.ducks) {
      const grant = { duckId, access: "read", context: true, wake: wake.includes(duckId) }
      await ducc("workspace.change", { kind: "grant", id, roomId, grant })
    }
    await pause(WATCH_BASELINE_MS)
  }

  /** Waits for the edit card of a save, so a step is not called quiet before the save landed. */
  private async noticed(roomId: string, before: Message[]): Promise<void> {
    const seen = new Set(before.map((message) => message.id))
    const deadline = Date.now() + CARD_MS
    while (Date.now() < deadline) {
      const posted = await messagesOf(roomId)
      if (posted.some((message) => message.author === "system" && !seen.has(message.id))) return
      await pause(POLL_MS)
    }
    throw new Error("the app posted no edit card: it did not see the change")
  }

  async callApi(prompt: string, context?: { vars?: { change?: Change } }) {
    try {
      const room = await this.open()
      const before = await messagesOf(room.id)
      const change = context?.vars?.change
      if (change === undefined) {
        await ducc("message.post", { roomId: room.id, text: prompt })
      } else {
        if (room.copy === undefined) throw new Error("a change step needs a workspace")
        const path = join(room.copy, change.file)
        const text = readFileSync(path, "utf8")
        if (!text.includes(change.find)) throw new Error(`${change.file} does not hold "${change.find}"`)
        writeFileSync(path, text.replace(change.find, change.replace))
        await this.noticed(room.id, before)
      }
      await this.settled(room.id)
      const seen = new Set(before.map((message) => message.id))
      const replies = (await messagesOf(room.id)).filter(
        (message) => !seen.has(message.id) && !NOT_DUCKS.has(message.author),
      )
      const calls = await Promise.all(replies.map((reply) => callsBehind(room.id, reply.id)))
      const said = replies.map((reply, at) =>
        [
          `${reply.author}: ${textOf(reply)}`,
          ...calls[at]!
            .filter((call) => PAGE_WRITERS.has(call.name))
            .map((call) => `[page ${reply.author} wrote with ${call.name}] ${call.args?.slice(0, ARGS_SHOWN)}`),
        ].join("\n"),
      )
      return {
        output: said.join("\n\n") || "(no duck answered)",
        metadata: {
          roomId: room.id,
          answered: [...new Set(replies.map((reply) => reply.author))].sort(),
          tools: [...new Set(calls.flat().map((call) => call.name))].sort(),
        },
      }
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    }
  }

  /**
   * Waits until the step is over: every duck in the channel has been idle for the settle window.
   * A duck that was woken and chose to say nothing is idle too, so silence ends a step the same
   * way an answer does.
   */
  private async settled(roomId: string): Promise<void> {
    const timeout = this.config.timeoutMs ?? 180_000
    const settle = this.config.settleMs ?? 6_000
    const started = Date.now()
    let quietSince = Date.now()
    while (Date.now() - started < timeout) {
      await pause(POLL_MS)
      const { agents } = await ducc<{ agents: Agent[] }>("debug.snapshot")
      const busy = agents.some(
        (agent) => agent.roomId === roomId && (agent.phase !== "idle" || agent.queue !== "idle"),
      )
      if (busy) quietSince = Date.now()
      else if (Date.now() - quietSince >= settle) return
    }
    throw new Error(`the ducks were still working after ${timeout / 1000}s`)
  }
}

async function messagesOf(roomId: string): Promise<Message[]> {
  return (await ducc<{ messages: Message[] }>("message.list", { roomId, limit: 500 })).messages
}

/** The tool calls a duck made to write one message. */
async function callsBehind(roomId: string, messageId: string): Promise<(Step & { name: string })[]> {
  const { steps } = await ducc<{ steps: Step[] }>("message.steps", { roomId, messageId })
  return steps.filter((step): step is Step & { name: string } => step.kind === "tool")
}

/** What a message says, as text: its prose, and the type of anything that is not prose. */
function textOf(message: Message): string {
  return message.parts
    .map((part) => (part.type === "text" ? (part.text ?? "") : `[${part.type}] ${JSON.stringify(part).slice(0, 1500)}`))
    .join("\n")
}
