import { resolve } from "node:path"

import { start } from "./compose"

/**
 * The command the app is started with (§1): `bun run dev [project]`. It starts
 * the core on the project folder — the current one when none is named — and
 * prints the one line that says where the app is. Everything else the app does
 * happens behind that line.
 */

const project = resolve(process.argv[2] ?? process.cwd())
const running = await start({ project })
const report = running.core.plugins.report()

process.stdout.write(`duck legion: ${running.url}\n`)
process.stdout.write(
  `plugins: ${report.plugins.map((plugin) => plugin.id).join(", ") || "none"}\n`,
)
for (const failure of report.failures) {
  process.stderr.write(
    `plugin refused: ${failure.pluginId ?? failure.dir} (${failure.stage}): ${failure.reason}\n`,
  )
}
if (!running.host.built) {
  process.stdout.write("the web app is not built: run `bun run build:web` for the browser app\n")
}

const stop = (): void => {
  void running.stop().finally(() => process.exit(0))
}
process.on("SIGINT", stop)
process.on("SIGTERM", stop)
