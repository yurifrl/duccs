import {
  client,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  type AgentCapabilities,
  type ClientContext,
  type Implementation,
  type PromptResponse,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionUpdate,
} from "@agentclientprotocol/sdk"
import type { CustomAgent } from "@duck/contracts"

/** What one session's updates reach (§3): the turn, or the usage refresh, that is listening. */
export interface SessionListener {
  /** One update the agent sent about the session it belongs to. */
  update(update: SessionUpdate): void
}

/** One agent process this plugin started, and the connection it speaks over (§3). */
export interface AgentRuntime {
  /** What the agent advertised when the connection was initialised (§3). */
  readonly capabilities: AgentCapabilities
  /** Who the agent says it is, when it says (§3). */
  readonly info: Implementation | undefined
  /** The process group the agent runs in, so a restart, and the app's exit, take it all along (§3). */
  readonly group: number
  /** The agent, for the requests and notifications one session needs (§3). */
  readonly agent: ClientContext
  /** Listens to one session's updates; the reply stops listening. */
  listen(sessionId: string, listener: SessionListener): () => void
  /** Whether the process is still the one this runtime started. */
  alive(): boolean
  /** What the process said as it went, for the line an error carries (§3). */
  cause(): string
  /** Ends the process and everything it started (§3). */
  stop(): Promise<void>
}

/** How long an agent gets to exit on its own before its process group is killed (§3). */
const GRACE_MS = 2_000
/** How much of what the process said on its error stream an error line keeps (§3). */
const CAUSE_CHARS = 400

/**
 * Starts one ACP agent and speaks to it for the first time (§3).
 *
 * The app offers no `fs` and no `terminal` capability, so the agent cannot ask it for a file or a
 * shell; what it does with tools of its own is beyond what the protocol can refuse, and its status
 * line says so. The process runs in its own group, so ending it ends whatever it started too.
 */
export async function openRuntime(agent: CustomAgent, cwd: string): Promise<AgentRuntime> {
  const child = spawn(agent, cwd)

  let said = ""
  void readErrors(child, (chunk) => {
    said = `${said}${chunk}`.slice(-CAUSE_CHARS)
  })

  const listeners = new Map<string, SessionListener>()
  const app = client({ name: "rubber-duck" })
  app.onNotification(methods.client.session.update, (context) => {
    listeners.get(context.params.sessionId)?.update(context.params.update)
  })
  app.onRequest(methods.client.session.requestPermission, (context) => refusal(context.params))

  const connection = app.connect(ndJsonStream(intake(child), child.stdout as ReadableStream<Uint8Array>))
  let capabilities: AgentCapabilities = {}
  let info: Implementation | undefined
  try {
    const answer = await connection.agent.request(methods.agent.initialize, {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: {},
      clientInfo: { name: "rubber-duck", version: "0.0.0" },
    })
    if (answer.protocolVersion !== PROTOCOL_VERSION) {
      throw new Error(`it speaks protocol version ${answer.protocolVersion}, this app speaks ${PROTOCOL_VERSION}`)
    }
    capabilities = answer.agentCapabilities ?? {}
    info = answer.agentInfo ?? undefined
  } catch (error) {
    const failure = new Error(`"${agent.name}" did not answer initialize: ${line(error)}${said === "" ? "" : `: ${said.trim()}`}`)
    connection.close()
    await end(child)
    throw failure
  }

  async function stop(): Promise<void> {
    connection.close()
    try {
      await child.stdin.end()
    } catch {
      // The process is already gone; its group is what matters then.
    }
    killGroup(child, "SIGTERM")
    const exited = await Promise.race([child.exited.then(() => true), Bun.sleep(GRACE_MS).then(() => false)])
    if (!exited) killGroup(child, "SIGKILL")
    await Promise.race([child.exited, Bun.sleep(GRACE_MS)])
  }

  return {
    capabilities,
    info,
    group: child.pid,
    agent: connection.agent,
    listen(sessionId, listener) {
      listeners.set(sessionId, listener)
      return () => {
        if (listeners.get(sessionId) === listener) listeners.delete(sessionId)
      }
    },
    alive: () => child.exitCode === null,
    cause: () =>
      said.trim() === "" ? `it exited with code ${String(child.exitCode)}` : said.trim(),
    stop,
  }
}

/** Starts the agent's command where its own variables say, in its own process group (§3). */
function spawn(agent: CustomAgent, cwd: string): Bun.Subprocess<"pipe", "pipe", "pipe"> {
  try {
    return Bun.spawn({
      cmd: [agent.command, ...agent.args],
      cwd,
      env: { ...process.env, ...agent.env },
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
      detached: true,
    })
  } catch (error) {
    throw new Error(`"${agent.name}" could not start: ${line(error)}`)
  }
}

/** Reads what the process says on its error stream until it stops (§3): the tail an error carries. */
async function readErrors(child: Bun.Subprocess<"pipe", "pipe", "pipe">, keep: (chunk: string) => void): Promise<void> {
  const decoder = new TextDecoder()
  try {
    for await (const chunk of child.stderr) keep(decoder.decode(chunk))
  } catch {
    // A stream that broke says nothing more; the process's exit is then the whole story.
  }
}

/** The agent's input as the stream the protocol writes (§3): JSON lines, flushed per message. */
function intake(child: Bun.Subprocess<"pipe", "pipe", "pipe">): WritableStream<Uint8Array> {
  const stdin = child.stdin
  return new WritableStream({
    async write(chunk) {
      stdin.write(chunk)
      await stdin.flush()
    },
    async close() {
      try {
        await stdin.end()
      } catch {
        // The process is already gone; its group is what matters then.
      }
    },
  })
}

/** Ends the agent's whole process group, so nothing it started is left behind (§3). */
function killGroup(child: Bun.Subprocess<"pipe", "pipe", "pipe">, signal: NodeJS.Signals): void {
  try {
    process.kill(-child.pid, signal)
  } catch {
    // The group is already gone.
  }
}

/** Waits for the process to be gone after a failed start, so a failure leaves nothing running (§3). */
async function end(child: Bun.Subprocess<"pipe", "pipe", "pipe">): Promise<void> {
  killGroup(child, "SIGTERM")
  const exited = await Promise.race([child.exited.then(() => true), Bun.sleep(GRACE_MS).then(() => false)])
  if (!exited) killGroup(child, "SIGKILL")
}

/**
 * Every request for permission is refused (§3, decision 5): the app offers no file and no terminal
 * access, and cannot check what an agent would do with a tool of its own, so it never says yes.
 */
function refusal(request: RequestPermissionRequest): RequestPermissionResponse {
  const rejected = request.options.find((option) => option.kind === "reject_once")
  return rejected === undefined
    ? { outcome: { outcome: "cancelled" } }
    : { outcome: { outcome: "selected", optionId: rejected.optionId } }
}

/** One line for a failure the app can name (§3). */
export function line(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Listens to one session's text, which is what both a turn and a usage answer read (§3): the chunks
 * the agent says as its answer, never the ones it echoes back as the caller's.
 */
export function onText(runtime: AgentRuntime, sessionId: string, sink: (text: string) => void): () => void {
  return runtime.listen(sessionId, {
    update(update) {
      if (update.sessionUpdate !== "agent_message_chunk") return
      if (update.content.type !== "text" || update.content.text.trim() === "") return
      sink(update.content.text)
    },
  })
}

/**
 * Asks one session what a turn asks, bounded by the duck's time (§3): when the time is up the agent
 * is told to cancel, and the call fails with the one line that says why rather than with whatever
 * the cancelled turn answers. A call that fails while the process is gone names what the process
 * said last, because a protocol error alone would not say which agent stopped.
 */
export async function askOnce(
  runtime: AgentRuntime,
  name: string,
  sessionId: string,
  text: string,
  afterMs: number,
): Promise<PromptResponse> {
  let timedOut = false
  let fail: (error: Error) => void = () => undefined
  const over = new Promise<never>((_resolve, reject) => {
    fail = reject
  })
  const timer = setTimeout(() => {
    timedOut = true
    void runtime.agent.notify(methods.agent.session.cancel, { sessionId }).catch(() => undefined)
    fail(new Error(`"${name}" did not finish in time, so it was cancelled`))
  }, afterMs)
  try {
    const asking = runtime.agent.request(methods.agent.session.prompt, {
      sessionId,
      prompt: [{ type: "text", text }],
    })
    // A call the deadline ended leaves this answer for nobody, so its failure is not a surprise.
    asking.catch(() => undefined)
    return await Promise.race([asking, over])
  } catch (error) {
    if (timedOut) throw error
    throw new Error(`"${name}" did not finish the turn: ${runtime.alive() ? line(error) : runtime.cause()}`)
  } finally {
    clearTimeout(timer)
  }
}
