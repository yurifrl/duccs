import type { SecretStore, SettingsKeyWrite } from "@duck/contracts"

import { CommandRefusedError } from "../client/commands"

/**
 * Where a key the person typed goes (§11): into the app's store, under its provider id, never into the
 * settings document — so no settings read, log line or data file can echo it back. A `null` value takes
 * the key out again. A computer without a store, and a store that refuses, are the same answer to the
 * person: the key was not saved, and why.
 */
export async function writeKey(secrets: SecretStore, write: SettingsKeyWrite): Promise<void> {
  try {
    if (!(await secrets.available())) throw new Error()
    if (write.value === null) await secrets.delete(write.provider)
    else await secrets.set(write.provider, write.value)
  } catch {
    // Backends can include the attempted value in an exception. Never forward it.
    throw new CommandRefusedError("Could not update the provider API key. The secret store is unavailable.")
  }
}
