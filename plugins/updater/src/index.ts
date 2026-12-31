import { type CoreServices, type PluginRegistrations, updateOperations } from "@duck/contracts"

import { THIS_COPY, createUpdater, type UpdaterOptions } from "./install"

/**
 * Updates for a copy of DUCCS that was installed as a command line. The desktop app replaces
 * itself through its shell and never asks here. A checkout, and a copy a package manager owns,
 * answer that there is nothing to install, because it is not this process's to replace.
 *
 * These operations answer the app's page, about the copy the core serving that page was
 * started from. `ducc update` asks the same updater about the copy the command was typed
 * into (command.ts), which need not be this one.
 */
export default function register(
  { commands }: Pick<CoreServices, "commands">,
  options: UpdaterOptions = { bundle: THIS_COPY },
): PluginRegistrations {
  const updater = createUpdater(options)
  commands.define("update.check", updateOperations["update.check"], async () => ({
    current: updater.running,
    update: await updater.check(),
  }))
  commands.define("update.install", updateOperations["update.install"], async () => ({
    installed: await updater.install(),
  }))
  return {}
}
