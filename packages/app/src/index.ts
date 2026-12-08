import { WIRE_LAUNCH_PREFIX } from "@duck/contracts"

import { start } from "./compose"
import { resolveConfigDir, resolveDataDir } from "./data-dir"

/**
 * The command the app is started with (§1): `bun run dev`. It starts the core on
 * the one data folder `resolveDataDir` names and prints the one line that says
 * where the app is. Everything else the app does happens behind that line.
 */

const running = await start({ dataDir: resolveDataDir(), configDir: resolveConfigDir() })
const report = running.core.plugins.report()

process.stdout.write(`${WIRE_LAUNCH_PREFIX}${running.url}\n`)
process.stdout.write(`plugins: ${report.plugins.map((plugin) => plugin.id).join(", ") || "none"}\n`)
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
