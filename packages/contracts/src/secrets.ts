/**
 * A provider key the app keeps outside the settings document (§11): one secret per provider id, in
 * the operating system's secret store, never in a file the page can read. A store answers
 * `available` because a computer without one (a bare Linux server) must say so instead of looking
 * like a machine whose keys were all never typed.
 *
 * A store that cannot answer says so by rejecting, and it is the caller that decides what a
 * rejection means: a reader that wants the environment to still answer reads it as nothing saved,
 * and must not read it as nothing to do. Silence would make a locked store look like a computer
 * whose keys were never typed, which is the one thing a person would not believe.
 */
export interface SecretStore {
  /** Whether this computer's store can be read and written at all. */
  available(): Promise<boolean>
  /** Whether a key is saved for this provider. */
  has(providerId: string): Promise<boolean>
  /** The key saved for this provider, or nothing when none is; rejects when the store cannot answer. */
  get(providerId: string): Promise<string | undefined>
  /** Saves a key for this provider, replacing whatever was there. */
  set(providerId: string, key: string): Promise<void>
  /** Removes the key saved for this provider; removing nothing is not an error. */
  delete(providerId: string): Promise<void>
}

/**
 * A store that keeps its keys in this process's memory and loses them with it (§11): what a test
 * runs on, and what a page's fixtures answer with. It is the whole rule of a `SecretStore`, so a
 * machine with no keychain is not modeled by it — a test that wants one says so.
 */
export function memorySecrets(initial: Readonly<Record<string, string>> = {}): SecretStore {
  const keys = new Map(Object.entries(initial))
  return {
    available: async () => true,
    has: async (providerId) => keys.has(providerId),
    get: async (providerId) => keys.get(providerId),
    set: async (providerId, key) => {
      keys.set(providerId, key)
    },
    delete: async (providerId) => {
      keys.delete(providerId)
    },
  }
}
