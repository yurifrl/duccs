import { resolve } from "node:path"

import { type CoreServices, type PluginRegistrations, updateOperations } from "@duck/contracts"

import { createUpdater, type UpdaterOptions } from "./install"

/**
 * Updates for a copy of DUCC that was installed as a command line. The desktop app replaces
 * itself through its shell and never asks here. A checkout, and a copy a package manager owns,
 * answer that there is nothing to install, because it is not this process's to replace.
 *
 * Both operations are offered to the command line and to the app's page, so `ducc update check`
 * and the control in the page's rail ask the same question and install the same build.
 */
export default function register(
  { commands }: Pick<CoreServices, "commands">,
  options: UpdaterOptions = { bundle: resolve(import.meta.dir, "../../..") },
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
