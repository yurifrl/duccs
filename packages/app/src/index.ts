import { WIRE_LAUNCH_PREFIX } from "@duck/contracts"
import { StorageLockError } from "@duck/core"
import { developmentOrigin, serveDevWeb } from "./dev-web"
import { localOptions, openWindow, WORKER } from "./runtime"

/** A short-lived child owns the data independently of the first window or terminal. */
async function serve() {
  const options = localOptions()
  const { openApplication } = await import("./compose")
  let timer: ReturnType<typeof setTimeout>
  let stopping = false
  const app = await openApplication(options, "session", () => check(300))

  async function stop() {
    if (stopping) return
    stopping = true
    clearTimeout(timer)
    await app.stop()
    process.exit(0)
  }

  function check(delay: number) {
    clearTimeout(timer)
    timer = setTimeout(async () => {
      if (app.connections() || stopping) return
      await app.core.idle()
      if (!app.connections()) await stop()
    }, delay)
  }
  // A launcher may have died before opening its first pipe.
  check(15000)
  process.on("SIGINT", stop)
  process.on("SIGTERM", stop)
}

async function launchWindow() {
  const { launch, socket } = await openWindow()
  const origin = developmentOrigin()
  const dev = origin ? await serveDevWeb(launch.url, origin) : undefined
  process.stdout.write(`${WIRE_LAUNCH_PREFIX}${dev?.url ?? launch.url}\n`)
  process.stdout.write(`plugins: ${launch.plugins.join(", ") || "none"}\n`)
  for (const failure of launch.failures) process.stderr.write(`plugin refused: ${failure}\n`)
  if (!launch.built)
    process.stdout.write("the web app is not built: run `bun run build:web` for the browser app\n")
  const close = () => {
    dev?.stop()
    socket.destroy()
  }
  process.on("SIGINT", close)
  process.on("SIGTERM", close)
}

try {
  if (process.argv.includes(WORKER)) await serve()
  else await launchWindow()
} catch (error) {
  if (error instanceof StorageLockError) process.exitCode = 75
  else {
    console.error(error instanceof Error ? error.message : "DUCC could not start")
    process.exitCode = 1
  }
}
