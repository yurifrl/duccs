/**
 * Live reload in development: Vite serves the web app from source and proxies the socket and plugin
 * modules to the core, so the window opens Vite's address. A release, or any run without
 * `NODE_ENV=development`, opens the core's own address and the built web app.
 */
import { dirname, join } from "node:path"

/** Where Vite serves the app, which the core also accepts as the app's origin; undefined outside
 * development. A compiled program is never in development, whatever its build wrote into
 * `NODE_ENV`: Bun's own flag says so on every system, where the folder it keeps a program's
 * modules in has another name on Windows. */
export function developmentOrigin(): string | undefined {
  if (process.env.NODE_ENV !== "development" || Bun.isStandaloneExecutable) return undefined
  return process.env.DUCC_DEV_ORIGIN ?? "http://127.0.0.1:5317"
}

/** Starts Vite against the core at `coreUrl` and returns the same app address, served by Vite. */
export async function serveDevWeb(coreUrl: string, origin: string) {
  const app = new URL(coreUrl)
  const dev = new URL(origin)
  const served = new URL(app)
  served.host = dev.host
  // A server already there that signs in to this core is another window's: share it.
  const running = await fetch(origin, { redirect: "manual" }).catch(() => undefined)
  if (running?.headers.get("location") === `/${app.search}`) return { url: served.href, stop: () => {} }
  // Fail here rather than open whatever else is listening there.
  try {
    Bun.serve({ hostname: dev.hostname, port: Number(dev.port), fetch: () => new Response() }).stop(true)
  } catch {
    throw new Error(`${origin} is in use. Close the other development window or set DUCC_DEV_ORIGIN.`)
  }
  const web = join(import.meta.dir, "../../../apps/web")
  const vite = join(dirname(Bun.resolveSync("vite/package.json", web)), "bin/vite.js")
  const server = Bun.spawn([process.execPath, vite], {
    cwd: web,
    // The launch query goes to Vite too, which hands it to whoever opens the bare address.
    env: { ...process.env, DUCK_CORE: `ws://${app.host}`, DUCC_DEV_ORIGIN: origin, DUCC_DEV_LAUNCH: app.search },
    // Stdout carries the launch line the desktop shell reads.
    stdin: "ignore", stdout: "ignore", stderr: "inherit",
  })
  const deadline = Date.now() + 30_000
  // The bare address redirects once Vite is up.
  while (!await fetch(origin).then((reply) => reply.ok, () => false)) {
    if (server.exitCode !== null || Date.now() > deadline) {
      server.kill()
      throw new Error("The development web server did not start.")
    }
    await Bun.sleep(100)
  }
  return { url: served.href, stop: () => server.kill() }
}
