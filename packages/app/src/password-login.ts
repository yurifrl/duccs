import { type HostExecutor, type LoginSource, loginName, validPassword } from "@duck/contracts"

export interface PasswordLogin {
  source(): LoginSource
  username(): string | undefined
  verify(username: string, password: string): Promise<boolean>
  save(username: string, password: string): Promise<void>
  remove(): Promise<void>
}

export class InvalidPassword extends Error {
  constructor() {
    super("Invalid workspace username or password.")
    this.name = "InvalidPassword"
  }
}

function credentials(username: string | undefined, password: string | undefined, token?: string) {
  const name = loginName(username)
  if (!name || !validPassword(password) || password === name || password === token) {
    throw new InvalidPassword()
  }
  return { username: name, password }
}

export function parsePasswordEnv(env: Readonly<Record<string, string | undefined>>) {
  const { DUCC_USERNAME, DUCC_PASSWORD, DUCC_TOKEN } = env
  if (DUCC_USERNAME === undefined && DUCC_PASSWORD === undefined) return
  return credentials(DUCC_USERNAME, DUCC_PASSWORD, DUCC_TOKEN)
}

interface Account {
  username: string
  password_hash: string
}

async function account(username: string, password: string, token: string): Promise<Account> {
  const valid = credentials(username, password, token)
  return { username: valid.username, password_hash: await Bun.password.hash(valid.password, "argon2id") }
}

/** The deployment can override the saved login without replacing it. Only a
 * committed change to the singleton row becomes visible to new sign-ins. */
export async function openPasswordLogin(host: HostExecutor, options: {
  credentials?: ReturnType<typeof parsePasswordEnv>
  token: string
  disabled?: boolean
}): Promise<PasswordLogin> {
  const { credentials: env, token, disabled } = options
  if (disabled) return login(host, token, undefined, "disabled")
  if (env) return login(host, token, await account(env.username, env.password, token), "environment")

  await host.exec(`CREATE TABLE IF NOT EXISTS ducc_password_login (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    username TEXT NOT NULL,
    password_hash TEXT NOT NULL CHECK (password_hash LIKE '$argon2id$%')
  )`)
  const saved = await host.get<Account>("SELECT username, password_hash FROM ducc_password_login WHERE id = 1")
  return login(host, token, saved)
}

// Keep the long-lived verifier outside the scope holding the deployment's plaintext input.
function login(
  host: HostExecutor, token: string, current: Account | undefined, locked?: "environment" | "disabled",
): PasswordLogin {
  function requireEditable() {
    if (locked) throw new Error("Workspace password management is disabled.")
  }

  return {
    source: () => locked ?? (current ? "saved" : "unset"),
    username: () => current?.username,
    async verify(username, password) {
      const saved = current
      if (!saved || !validPassword(password)) return false
      // Verify before comparing usernames and discard the result if the account changed.
      const valid = await Bun.password.verify(password, saved.password_hash, "argon2id")
      return valid && saved === current && password !== token && loginName(username) === saved.username
    },
    async save(username, password) {
      requireEditable()
      const next = await account(username, password, token)
      await host.run(
        `INSERT INTO ducc_password_login (id, username, password_hash) VALUES (1, ?, ?)
         ON CONFLICT (id) DO UPDATE SET username = EXCLUDED.username, password_hash = EXCLUDED.password_hash`,
        next.username, next.password_hash,
      )
      current = next
    },
    async remove() {
      requireEditable()
      await host.run("DELETE FROM ducc_password_login WHERE id = 1")
      current = undefined
    },
  }
}
