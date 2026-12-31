import { type AppUpdate, CommandError, exitCode } from "@duck/contracts"

import { THIS_COPY, createUpdater, type Updater } from "./install"

const USAGE = "Usage: ducc update check\n       ducc update install"

/**
 * `ducc update`: the copy of DUCCS the command was typed into looks for the build that replaces
 * it, or installs that build. The program answers this itself and asks no core. The core that
 * owns the data folder is shared and may have been started by another copy, the desktop app's
 * for one, and it would answer for that copy.
 */
export async function main(args: string[], updater: Updater = createUpdater({ bundle: THIS_COPY })): Promise<number> {
  const [action, ...extra] = args
  if (extra.length || (action !== "check" && action !== "install")) {
    console.error(USAGE)
    return exitCode({ code: "usage" })
  }
  try {
    if (action === "install") {
      console.log(`DUCCS ${await updater.install()} is installed. It starts the next time DUCCS does.`)
    } else {
      console.log(found(updater, await updater.check()))
    }
    return exitCode()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return exitCode(error instanceof CommandError ? error : { code: "failed" })
  }
}

/** What a check says: the build that replaces this copy, or why there is none to install. */
function found(updater: Updater, update: AppUpdate | null): string {
  if (!update) {
    return updater.owned
      ? `DUCCS ${updater.running} is the newest build.`
      : `DUCCS ${updater.running}. This copy is updated by whatever installed it.`
  }
  if (typeof update.blocked === "string") return `DUCCS ${update.version}. ${update.blocked}`
  const notes = update.notes.trim()
  return [
    `DUCCS ${update.version} is available. You have ${update.current}.`,
    ...(notes ? ["", notes] : []),
    "",
    "Install it with: ducc update install",
  ].join("\n")
}
