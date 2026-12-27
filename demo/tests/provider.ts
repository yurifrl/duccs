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

/** The authors that are not ducks: the person, and the app's own lines such as an edit card. */
const NOT_DUCKS = new Set(["you", "system"])

const POLL_MS = 1000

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
      await ducc("workspace.open", { roomId: room.id, path: copy })
      return { id: room.id, copy }
    })()
    return this.room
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
      }
      await this.settled(room.id)
      const seen = new Set(before.map((message) => message.id))
      const replies = (await messagesOf(room.id)).filter(
        (message) => !seen.has(message.id) && !NOT_DUCKS.has(message.author),
      )
      const tools = await Promise.all(replies.map((reply) => toolsOf(room.id, reply.id)))
      return {
        output: replies.map((reply) => `${reply.author}: ${textOf(reply)}`).join("\n\n") || "(no duck answered)",
        metadata: {
          roomId: room.id,
          answered: [...new Set(replies.map((reply) => reply.author))].sort(),
          tools: [...new Set(tools.flat())].sort(),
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

/** The names of the tools a duck called to write one message. */
async function toolsOf(roomId: string, messageId: string): Promise<string[]> {
  const { steps } = await ducc<{ steps: { kind?: string; name?: string; tool?: string }[] }>(
    "message.steps",
    { roomId, messageId },
  )
  return steps.flatMap((step) => step.name ?? step.tool ?? [])
}

/** What a message says, as text: its prose, and the type of anything that is not prose. */
function textOf(message: Message): string {
  return message.parts
    .map((part) => (part.type === "text" ? (part.text ?? "") : `[${part.type}] ${JSON.stringify(part).slice(0, 1500)}`))
    .join("\n")
}
