import { existsSync } from "node:fs"
import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { WIRE_LAUNCH_PREFIX } from "@duck/contracts"
import { verifiedRelease } from "@duck/contracts/release"
import { liveLockOwner, resolvePaths } from "@duck/core"
import { STOP_SHARED_CORE } from "../src/runtime"

/** Source and packaged launchers use the same two lines. Keep the token in memory
 * and return only the parsed fields, even if a launch fails halfway through. */
export async function readLaunch(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let text = ""
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) throw new Error("The launcher exited before reporting its URL and plugins")
      text += decoder.decode(chunk.value, { stream: true })
      const complete = text.slice(0, text.lastIndexOf("\n") + 1).split(/\r?\n/)
      const line = complete.find(item => item.startsWith(WIRE_LAUNCH_PREFIX))
      const plugins = complete.find(item => item.startsWith("plugins: "))
      if (line && plugins) {
        const url = line.slice(WIRE_LAUNCH_PREFIX.length).trim()
        return { url, pluginIds: plugins.slice("plugins: ".length).split(", ") }
      }
    }
  } finally {
    reader.releaseLock()
  }
}

/** The last client releases its local connection before the shared core exits. */
export async function awaitShutdown(lock: string) {
  const deadline = Date.now() + 5000
  while (existsSync(lock) && Date.now() < deadline) await Bun.sleep(25)
  if (existsSync(lock)) throw new Error("The shared core did not release its lock")
}

/** Launch a previously verified pair for the package or browser gate. The
 * caller owns the scratch install so a deliberate restart can reuse it. */
export async function launchPackaged(
  root: string, paths: { dataDir: string; configDir: string; home: string },
) {
  const { dataDir, configDir, home } = paths
  const { lock } = resolvePaths(dataDir, configDir)
  if (liveLockOwner(lock)) throw new Error("The isolated install is already running")
  const core = await verifiedRelease(root)
  const web = await verifiedRelease(join(core.dir, "apps/web/dist"))
  const binaries = core.files.filter(file => /^duck-core-[^/]+$/.test(file.path))
  if (binaries.length !== 1) throw new Error("Expected exactly one packaged executable")
  await mkdir(home, { recursive: true })
  const program = join(core.dir, binaries[0].path)
  const options = {
    cwd: home, stdin: "ignore", stderr: "inherit",
    env: {
      HOME: home, PATH: join(home, "no-native-tools"),
      DUCK_DATA_DIR: dataDir, DUCK_CONFIG_DIR: configDir,
    },
  } as const
  const child = Bun.spawn([program], { ...options, stdout: "pipe" })
  async function stop() {
    if (child.exitCode === null) child.kill("SIGTERM")
    await child.exited
    await awaitShutdown(lock)
  }

  /** What an update does first: end the shared core while the launcher is still connected. */
  async function retire() {
    const job = Bun.spawn([program, STOP_SHARED_CORE], { ...options, stdout: "ignore" })
    const status = await job.exited
    if (status !== 0) throw new Error(`Stopping the shared core exited with ${status}`)
    if (existsSync(lock)) throw new Error("The stopped core did not release its lock")
    // The launcher holds a pipe to the core and nothing else, so it ends once it is cut off.
    const late = setTimeout(() => child.kill(), 10000)
    await child.exited
    clearTimeout(late)
    if (child.signalCode !== null) throw new Error("The connected launcher was not cut off")
  }

  const timer = setTimeout(() => child.kill(), 30000)
  try {
    const { url, pluginIds } = await readLaunch(child.stdout)
    const { origin } = new URL(url)
    if (!origin.startsWith("http://127.0.0.1:")) throw new Error("Expected a loopback host")
    for (const { path } of core.files) {
      const plugin = /^plugins\/([^/]+)\/plugin\.json$/.exec(path)?.[1]
      if (plugin && !pluginIds.includes(plugin)) throw new Error(`Plugin failed to load: ${plugin}`)
    }
    const owner = liveLockOwner(lock)
    if (!owner) throw new Error("The packaged core lost its isolated data folder")
    return { core, web, origin, url, stop, retire, pluginIds, corePid: owner.pid }
  } catch (error) {
    await stop()
    throw error
  } finally {
    clearTimeout(timer)
  }
}
