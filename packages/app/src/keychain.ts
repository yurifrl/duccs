import type { SecretStore } from "@duck/contracts"

/** The service every item this app saves is filed under, so nothing else on the computer collides. */
const SERVICE = "ducc"

/** A name no provider can have, read only to learn whether the platform has a store at all (§11). */
const PROBE = "store-check"

/**
 * The platform's secret store as this app calls it: one item per provider id. Written out as a
 * contract of its own so a test can hand in a record and the app's own store stays untouched.
 */
export interface Keychain {
  get(options: { service: string; name: string }): Promise<string | null>
  set(options: { service: string; name: string; value: string }): Promise<void>
  delete(options: { service: string; name: string }): Promise<boolean>
}

/**
 * The key store the app runs on (§11): the operating system's own, under a service named after the
 * app and an item named after the provider. The platform's store is the only place a key is
 * written, so no file the page can read holds one.
 *
 * A computer without a store (a bare Linux server, a container) answers `available` with false
 * rather than failing to start: the page then says a key cannot be saved here and the environment
 * keeps working as it did.
 */
export function keychainSecrets(keychain: Keychain = Bun.secrets): SecretStore {
  const at = (providerId: string): { service: string; name: string } => ({
    service: SERVICE,
    name: providerId,
  })
  return {
    async available() {
      try {
        await keychain.get(at(PROBE))
        return true
      } catch {
        return false
      }
    },
    async has(providerId) {
      return (await keychain.get(at(providerId))) !== null
    },
    async get(providerId) {
      return (await keychain.get(at(providerId))) ?? undefined
    },
    async set(providerId, key) {
      await keychain.set({ ...at(providerId), value: key })
    },
    async delete(providerId) {
      await keychain.delete(at(providerId))
    },
  }
}
