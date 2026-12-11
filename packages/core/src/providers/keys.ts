import type { SecretStore, SettingsKeyWrite } from "@duck/contracts"

import { CommandRefusedError } from "../client/commands"

/**
 * Where a key the person typed goes (§11): into the app's store, under its provider id, never into the
 * settings document — so no settings read, log line or data file can echo it back. A `null` value takes
 * the key out again. A computer without a store, and a store that refuses, are the same answer to the
 * person: the key was not saved, and why.
 */
export async function writeKey(secrets: SecretStore, write: SettingsKeyWrite): Promise<void> {
  if (!(await secrets.available())) {
    throw new CommandRefusedError(
      "keychain unavailable: this computer has no store for a provider key",
    )
  }
  try {
    if (write.value === null) {
      await secrets.delete(write.provider)
      return
    }
    await secrets.set(write.provider, write.value)
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error)
    throw new CommandRefusedError(
      `keychain unavailable: the key for "${write.provider}" was not saved: ${why}`,
    )
  }
}
