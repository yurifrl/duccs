/**
 * The manifest rules (§2): a plugin names the app version it needs, and the
 * host refuses it when this build does not meet that. Nothing else in the
 * manifest is a gate.
 */

/** True when `buildVersion` satisfies the requirement the manifest states. */
export function satisfiesBuildVersion(buildVersion: string, requirement: string): boolean {
  try {
    return Bun.semver.satisfies(buildVersion, requirement)
  } catch {
    return false
  }
}
