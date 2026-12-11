import type { CredentialStore } from "@earendil-works/pi-ai"

import type { LogPort, SecretStore } from "@duck/contracts"

/**
 * The app's key store as pi-ai's credential store (§11): the seam pi resolves a request's auth
 * through, so a key saved here owns its provider and the environment answers only when nothing is
 * saved. pi reads it for every resolution, so a key saved or removed while the app runs is used on
 * the next model call, with no restart and no rebuilt catalog.
 *
 * A store that cannot answer is no saved key, not a failed request. pi ends a resolution on a
 * rejected read and never asks the environment, so a locked keychain would take away a key the
 * person exported — this seam, the one place a `SecretStore` becomes pi's, reads the rejection as
 * "nothing saved" and lets the environment answer. The failure is said once per provider, through
 * the log the catalog was given, and never with the key.
 */
export function credentialStore(secrets: SecretStore, log?: LogPort): CredentialStore {
  const told = new Set<string>()

  /** The key saved for a provider, with a store that cannot answer read as nothing saved (§11). */
  const saved = async (providerId: string): Promise<string | undefined> => {
    try {
      return await secrets.get(providerId)
    } catch (error) {
      if (!told.has(providerId)) {
        told.add(providerId)
        log?.warn("the key store could not be read; the environment answers instead", {
          providerId,
          error: error instanceof Error ? error.message : String(error),
        })
      }
      return undefined
    }
  }

  return {
    async read(providerId) {
      const key = await saved(providerId)
      return key === undefined ? undefined : { type: "api_key", key }
    },
    // pi lists credentials to show accounts; a keychain cannot be walked, and this app never asks.
    async list() {
      throw new Error("the operating system's keychain cannot be listed")
    },
    // pi's only write path, kept real so a login through pi would land in the same store: it sees
    // the key saved now and writes back what it answers, or removes the provider's key.
    async modify(providerId, change) {
      const key = await saved(providerId)
      const next = await change(key === undefined ? undefined : { type: "api_key", key })
      if (next === undefined) {
        await secrets.delete(providerId)
        return undefined
      }
      if (next.type !== "api_key" || next.key === undefined) {
        throw new Error(`a provider is stored by its api key here, not a ${next.type} credential`)
      }
      await secrets.set(providerId, next.key)
      return next
    },
    async delete(providerId) {
      await secrets.delete(providerId)
    },
  }
}
