import { readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * The app's version has one home: the `VERSION` file at the root of a checkout, which a release
 * bumps and every bundle a build makes carries at its own root. A release's file says `X.Y.Z`.
 * A build of main between releases says `X.Y.Z-nightly.<UTC minute>`: its base is the release it
 * follows, and the minute orders it against every other build of main.
 */
export const VERSION_FILE = "VERSION"

const NIGHTLY = "nightly"
const NUMBERS = String.raw`(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)`
const RELEASE = new RegExp(`^${NUMBERS}$`)
const BUILD = new RegExp(`^${NUMBERS}(-${NIGHTLY}\\.\\d{12})?$`)

/** Which builds replace a build: a release is replaced by the next release, a nightly by the next build of main. */
export type Channel = "stable" | typeof NIGHTLY

/** The version the root's `VERSION` file declares. A build with no version cannot name itself, so it stops here. */
export function readVersion(root: string): string {
  const file = join(root, VERSION_FILE)
  const version = readFileSync(file, "utf8").trim()
  if (!BUILD.test(version)) throw new Error(`${file} must hold X.Y.Z, or the name of a nightly of it`)
  return version
}

/** The name of the build of main made at `at`, on top of the release `base`. */
export function nightlyVersion(base: string, at: Date): string {
  if (!RELEASE.test(base)) throw new Error(`A nightly is named after a release, not after ${base}`)
  const minute = at.toISOString().slice(0, 16).replace(/[-:T]/g, "")
  return `${base}-${NIGHTLY}.${minute}`
}

/** Whether `version` is a release's own name, `X.Y.Z`, and not a nightly's or anything else. */
export function isRelease(version: string): boolean {
  return RELEASE.test(version)
}

export function channelOf(version: string): Channel {
  return version.includes(`-${NIGHTLY}.`) ? NIGHTLY : "stable"
}

/** The release a build belongs to: a nightly made after 0.3.0 has what 0.3.0 has. */
export function releaseOf(version: string): string {
  const dash = version.indexOf("-")
  return dash < 0 ? version : version.slice(0, dash)
}
