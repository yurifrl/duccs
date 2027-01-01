import { spawn } from "node:child_process"
import { join } from "node:path"
import { connect, connectLink, deploymentTransport } from "@duck/client"
import type { OperationClient, SurfaceClient } from "@duck/contracts"
import { createLogger, liveLockOwner, resolvePaths, StorageLockError } from "@duck/core"
import { resolveConfigDir, resolveDataDir } from "./data-dir"
import { dial, localSocket, requestStop, requestWeb } from "./pipe"

export { resolveConfigDir }
export const WORKER = "--shared-core"
/** The desktop shell runs this role before it replaces the build (`shell.rs`, same name). */
export const STOP_SHARED_CORE = "--stop-shared-core"

export async function loadAlternatives() {
  return (await import("./alternatives")).alternatives
}

function localMode() {
  return !process.env.DUCC_MODE || process.env.DUCC_MODE === "local"
}

export function localOptions() {
  if (!localMode()) {
    throw new Error("This launcher uses local storage. Run ducc-production for PostgreSQL or connect with DUCC_URL.")
  }
  return {
    dataDir: resolveDataDir(),
    configDir: resolveConfigDir(),
    mcpToken: process.env.DUCC_MCP_TOKEN,
    log: createLogger({
      sink: ({ level, scope, message }) => {
        if (level === "error") console.error(`[${scope}] ${message}`)
      },
    }),
  }
}

// In a packaged desktop app the executable itself is the core entry point.
function spawnOwner() {
  const entry = Bun.isStandaloneExecutable ? [] : [join(import.meta.dir, "index.ts")]
  const child = spawn(process.execPath, [...entry, WORKER], {
    stdio: "ignore",
    detached: true,
    windowsHide: true,
  })
  child.unref()
  return child
}

type Mode = "command" | "session" | "attach"

/** Help can use live plugin definitions without opening storage when no core is running. */
export function hasLocalSession(): boolean {
  if (!localMode()) return false
  const { lock } = resolvePaths(resolveDataDir())
  const channel = liveLockOwner(lock)?.channel
  return !!channel && channel !== "command"
}

/**
 * Decide ownership before dispatch. Only connection setup is retried. Once a
 * command has been sent, a lost reply can never cause a second execution.
 */
async function resolveLocal(mode: Mode) {
  const options = localOptions()
  const { lock } = resolvePaths(options.dataDir, options.configDir)
  const deadline = Date.now() + 15000
  let child: ReturnType<typeof spawnOwner> | undefined
  let delay = 15
  do {
    const owner = liveLockOwner(lock)
    if (owner) {
      if (!owner.channel) {
        throw new Error(
          "This DUCCS session predates automatic connections. Restart the running app once, then retry.",
        )
      }
      if (owner.channel !== "command") {
        try {
          const socket = await dial(owner.channel)
          return { kind: "pipe" as const, socket, channel: owner.channel }
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code
          if (code !== "ENOENT" && code !== "ECONNREFUSED") throw error
        }
      }
    } else if (mode === "command") {
      const { openApplication } = await import("./compose")
      try {
        const app = await openApplication(options, "command")
        return { kind: "direct" as const, app }
      } catch (error) {
        if (!(error instanceof StorageLockError)) throw error
      }
    } else if (mode === "attach") {
      throw new Error("No DUCCS session is running. Omit --connect to run the command locally.")
    } else if (!child || child.exitCode === 75) {
      child = spawnOwner()
    } else if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error("DUCCS could not start. Check access to the data folder and retry.")
    }
    await Bun.sleep(delay)
    delay = Math.min(150, delay * 2)
  } while (Date.now() < deadline)
  throw new Error("DUCCS is still starting or busy with another command. Try again shortly.")
}

/**
 * Ends whatever holds the data folder: a command is waited for, a shared core is told to stop
 * and cuts off everything connected to it. Returns once the folder is free of that owner.
 */
export async function stopSharedCore(): Promise<void> {
  const options = localOptions()
  const { lock } = resolvePaths(options.dataDir, options.configDir)
  const deadline = Date.now() + 15000
  let asked: number | undefined
  let delay = 15
  do {
    const owner = liveLockOwner(lock)
    // A different process after the one asked is a new owner, not the one this was to end.
    if (!owner || (asked !== undefined && owner.pid !== asked)) return
    if (asked === undefined && owner.channel && owner.channel !== "command") {
      try {
        const socket = await dial(owner.channel)
        // An owner that never answers must not hold this past the deadline.
        socket.setTimeout(Math.max(1, deadline - Date.now()), () => socket.destroy())
        await requestStop(socket, owner.channel)
        asked = owner.pid
        continue
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code !== "ENOENT" && code !== "ECONNREFUSED") throw error
      }
    }
    await Bun.sleep(delay)
    delay = Math.min(150, delay * 2)
  } while (Date.now() < deadline)
  throw new Error("DUCCS is still using its data folder. Close terminal chats and MCP sessions, then try again.")
}

interface ClientOptions {
  local?: boolean
  connect?: boolean
  onDisconnect?: () => void
}

export async function openClient(
  surface: Exclude<SurfaceClient, "web">,
  options: ClientOptions = {},
): Promise<OperationClient> {
  const url = process.env.DUCC_URL
  if (url && !options.local) {
    if (surface === "tui") throw new Error("The terminal requires a local session. Unset DUCC_URL to continue.")
    try {
      if (process.env.DUCC_TOKEN && !url.includes("?")) {
        return await connectLink(deploymentTransport(url, process.env.DUCC_TOKEN), surface, undefined, options.onDisconnect)
      }
      return await connect(url, surface, undefined, options.onDisconnect)
    } catch (cause) {
      // Never redirect a command aimed at an explicit session to a different data folder.
      throw new Error(
        "Could not connect using DUCC_URL. Check the address and DUCC_TOKEN. Unset DUCC_URL for automatic local startup.",
        {
          cause,
        },
      )
    }
  }
  const mode = options.connect ? "attach" : surface === "cli" ? "command" : "session"
  const runtime = await resolveLocal(mode)
  if (runtime.kind === "direct") {
    const { app } = runtime
    const client = app.core.commands.direct("cli")
    return {
      ...client,
      async close() {
        client.close()
        await app.stop()
      },
    }
  }
  const { channel, socket } = runtime
  return connectLink(
    {
      url: "local",
      token: channel,
      socket: () => localSocket(socket),
      reconnect: false,
    },
    surface,
    undefined,
    options.onDisconnect,
  )
}

/** Desktop and web keep a lease on the same core as MCP sessions. */
export async function openWindow() {
  const runtime = await resolveLocal("session")
  if (runtime.kind !== "pipe") throw new Error("DUCCS session required")
  const { socket, channel } = runtime
  try {
    const launch = await requestWeb(socket, channel)
    return { launch, socket }
  } catch (error) {
    socket.destroy()
    throw error
  }
}
