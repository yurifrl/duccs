import { resolve } from "node:path"
import { readVersion } from "@duck/contracts/version"

/** The repo this build was started from, where the bundled plugins and the web build live. */
export function repoRoot(): string {
  return resolve(import.meta.dir, "../../..")
}

/**
 * The build's version (§2): the one the root `VERSION` file declares, read once here — in the
 * checkout, and in every bundle a build makes, which is laid out the same way — so a plugin's
 * `appVersion` is compared against a version someone actually bumped. A plugin whose
 * `appVersion` this does not satisfy is refused. It sits apart from the composition root so
 * that a program can say which build it is without loading the app.
 */
export const APP_VERSION = readVersion(repoRoot())
