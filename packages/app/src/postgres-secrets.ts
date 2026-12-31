import { createCipheriv, createDecipheriv, createSecretKey, randomBytes, type KeyObject } from "node:crypto"
import type { HostExecutor, SecretStore } from "@duck/contracts"

const algorithm = "aes-256-gcm"
const nonceBytes = 12
const tagBytes = 16

/** The server receives this independently of its database and workspace access token. */
export function deploymentKey(value: string | undefined): KeyObject | undefined {
  if (value === undefined) return
  if (!/^[0-9a-f]{64}$/i.test(value)) {
    throw new Error("Set DUCC_SECRETS_KEY to 32 random bytes encoded as 64 hexadecimal characters.")
  }
  return createSecretKey(Buffer.from(value, "hex"))
}

type Purpose = "provider-key" | "web-auth"

function context(name: string, purpose: Purpose) {
  return Buffer.from("ducc/" + purpose + "/v1\0" + name)
}

function seal(key: KeyObject, provider: string, value: string, purpose: Purpose = "provider-key") {
  const nonce = randomBytes(nonceBytes)
  const cipher = createCipheriv(algorithm, key, nonce, { authTagLength: tagBytes })
  cipher.setAAD(context(provider, purpose))
  const body = cipher.update(value, "utf8")
  return Buffer.concat([nonce, body, cipher.final(), cipher.getAuthTag()])
}

function unseal(key: KeyObject, provider: string, sealed: Uint8Array, purpose: Purpose = "provider-key"): string {
  try {
    const nonce = sealed.subarray(0, nonceBytes)
    const cipher = createDecipheriv(algorithm, key, nonce, { authTagLength: tagBytes })
    cipher.setAAD(context(provider, purpose))
    cipher.setAuthTag(sealed.subarray(-tagBytes))
    const body = cipher.update(sealed.subarray(nonceBytes, -tagBytes))
    return Buffer.concat([body, cipher.final()]).toString("utf8")
  } catch {
    const label = purpose === "provider-key" ? "provider keys" : "sign-in configuration"
    throw new Error("Cannot open saved " + label + ". Check DUCC_SECRETS_KEY and the stored data.")
  }
}

/** The core and model catalog never receive the application's sign-in credentials.
 * A primary key makes the first successful callback the only possible installer. */
export async function openSignInStore(host: HostExecutor, key?: KeyObject) {
  await host.exec(`CREATE TABLE IF NOT EXISTS ducc_sign_in (
    name TEXT PRIMARY KEY,
    sealed BYTEA NOT NULL
  )`)
  const row = await host.get<{ sealed: Uint8Array }>("SELECT sealed FROM ducc_sign_in WHERE name = ?", "google")
  if (!key) {
    if (row) throw new Error("Set DUCC_SECRETS_KEY to unlock saved sign-in configuration.")
    return undefined
  }
  return {
    saved: row && unseal(key, "google", row.sealed, "web-auth"),
    async install(value: string) {
      await host.run("INSERT INTO ducc_sign_in (name, sealed) VALUES (?, ?)", "google",
        seal(key, "google", value, "web-auth"))
    },
    async remove() {
      await host.run("DELETE FROM ducc_sign_in WHERE name = ?", "google")
    },
  }
}

/**
 * One DUCCS core owns the database. Hold only encrypted rows in memory so resolving
 * credentials during a Pi turn never waits for an enclosing host transaction.
 * Publish changes after the host's serialized statement has committed.
 */
export async function openPostgresSecrets(host: HostExecutor, key?: KeyObject): Promise<SecretStore> {
  await host.exec(`CREATE TABLE IF NOT EXISTS ducc_provider_secrets (
    provider TEXT PRIMARY KEY,
    sealed BYTEA NOT NULL
  )`)
  const rows = await host.all<{ provider: string; sealed: Uint8Array }>(
    "SELECT provider, sealed FROM ducc_provider_secrets",
  )
  const saved = new Map<string, Uint8Array>()
  function required() {
    if (!key) throw new Error("Set DUCC_SECRETS_KEY to use saved provider keys.")
    return key
  }
  // Check every row before Pi can fall back to a different account or accept a replacement.
  for (const { provider, sealed } of rows) {
    unseal(required(), provider, sealed)
    saved.set(provider, sealed)
  }

  return {
    available: async () => key !== undefined,
    has: async provider => saved.has(provider),
    async get(provider) {
      const sealed = saved.get(provider)
      return sealed && unseal(required(), provider, sealed)
    },
    async set(provider, value) {
      const sealed = seal(required(), provider, value)
      await host.run(
        `INSERT INTO ducc_provider_secrets (provider, sealed) VALUES (?, ?)
         ON CONFLICT (provider) DO UPDATE SET sealed = EXCLUDED.sealed`,
        provider, sealed,
      )
      saved.set(provider, sealed)
    },
    async delete(provider) {
      required()
      await host.run("DELETE FROM ducc_provider_secrets WHERE provider = ?", provider)
      saved.delete(provider)
    },
  }
}
