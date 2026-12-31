#!/usr/bin/env bun
import { resolve } from "node:path"
import { type Channel, channelOf, nightlyVersion, readVersion } from "../packages/contracts/src/version"

/**
 * The version the build of the checkout at `root` carries on `channel`. A release carries what its
 * `VERSION` file says, which must then be a release's own version. A nightly is named after that
 * version and the minute `at`, so a push asks once and hands the answer to every installer.
 */
export function buildVersion(root: string, channel: Channel, at: Date): string {
  const version = readVersion(root)
  if (channel === "nightly") return nightlyVersion(version, at)
  if (channelOf(version) !== "stable") throw new Error(`A release needs a version of its own, not a nightly's: ${version}`)
  return version
}

if (import.meta.main) {
  const channel = Bun.argv[2]
  if (channel !== "stable" && channel !== "nightly") throw new Error("Usage: version.ts stable|nightly")
  console.log(buildVersion(resolve(import.meta.dir, ".."), channel, new Date()))
}
