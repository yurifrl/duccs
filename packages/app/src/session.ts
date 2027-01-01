import { WIRE_LAUNCH_PREFIX } from "@duck/contracts"
import { StorageLockError } from "@duck/core"
import { developmentOrigin, serveDevWeb } from "./dev-web"
import { localOptions, openWindow, stopSharedCore } from "./runtime"

/** What a launcher's exit says when the data folder is another process's, so its starter tries again. */
const LOCKED = 75

/** A short-lived child owns the data independently of the first window or terminal. */
async function serve() {
  const options = localOptions()
  const { openApplication } = await import("./compose")
  let timer: ReturnType<typeof setTimeout>
  let stopping = false
  async function stop() {
    if (stopping) return
    stopping = true
    clearTimeout(timer)
    // A launcher can ask before the application is returned, so wait for it rather than name it.
    await (await opening).stop()
    process.exit(0)
  }

  const opening = openApplication(options, "session", { onEmpty: () => check(300), onStop: stop })
  const app = await opening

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

/** Takes a window's place on the shared core and prints where the app is. The place is held
 * until this process ends. */
async function launchWindow(): Promise<string> {
  const { launch, socket } = await openWindow()
  const origin = developmentOrigin()
  const dev = origin ? await serveDevWeb(launch.url, origin) : undefined
  const url = dev?.url ?? launch.url
  process.stdout.write(`${WIRE_LAUNCH_PREFIX}${url}\n`)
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
  return url
}

/** Shows an address in the person's browser. Where there is none to start, the printed line is still there. */
function openBrowser(url: string) {
  const command =
    process.platform === "darwin" ? ["open", url]
    : process.platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler", url]
    : ["xdg-open", url]
  try {
    Bun.spawn(command, { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).unref()
  } catch {
    // No browser to start.
  }
}

async function run(role: () => Promise<unknown>) {
  try {
    await role()
  } catch (error) {
    if (error instanceof StorageLockError) process.exitCode = LOCKED
    else {
      console.error(error instanceof Error ? error.message : "DUCCS could not start")
      process.exitCode = 1
    }
  }
}

/** The shared core that every launcher of one data folder connects to. */
export const shared = () => run(serve)

/** Ends the shared core, so that the build it runs from can be replaced. */
export const retiring = () => run(stopSharedCore)

/** A window's launcher, for whatever reads the launch line: the desktop shell, a script. */
export const windowed = () => run(launchWindow)

/** The app in the person's own browser. */
export const web = () => run(async () => openBrowser(await launchWindow()))
