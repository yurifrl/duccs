import { releaseOf } from "@duck/contracts/version"

/**
 * The manifest rules (§2): a plugin names the app version it needs, and the
 * host refuses it when this build does not meet that. Nothing else in the
 * manifest is a gate.
 */

/**
 * True when `buildVersion` satisfies the requirement the manifest states. A build between
 * releases is compared as the release it belongs to: a semver range matches no prerelease
 * unless it names one, so a nightly compared under its own name would lose every plugin.
 */
export function satisfiesBuildVersion(buildVersion: string, requirement: string): boolean {
  try {
    return Bun.semver.satisfies(releaseOf(buildVersion), requirement)
  } catch {
    return false
  }
}
