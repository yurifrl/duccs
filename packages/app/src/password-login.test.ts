import { expect, spyOn, test } from "bun:test"
import type { HostExecutor } from "@duck/contracts"
import { openEngineStorage, openPostgresStorage } from "@duck/engine-pi"
import { postgresFixture } from "@duck/engine-pi/testing"

import { InvalidPassword, openPasswordLogin, parsePasswordEnv } from "./password-login"

const token = crypto.randomUUID()
const name = "Shared workspace"
const password = crypto.randomUUID()
const credentials = { username: name, password }

test("only an absent pair leaves the deployment password unset", () => {
  expect(parsePasswordEnv({})).toBeUndefined()
  const parsed = parsePasswordEnv({ DUCC_USERNAME: "  " + name + "  ", DUCC_PASSWORD: " " + password + " " })
  expect(parsed?.username).toBe(name)
  expect(parsed?.password === " " + password + " ").toBe(true)
  for (const env of [
    { DUCC_USERNAME: name }, { DUCC_PASSWORD: password }, { DUCC_USERNAME: "", DUCC_PASSWORD: "" },
    { DUCC_USERNAME: name, DUCC_PASSWORD: token, DUCC_TOKEN: token },
  ]) {
    expect(() => parsePasswordEnv(env)).toThrow(InvalidPassword)
    expect(() => parsePasswordEnv(env)).toThrow(/^Invalid workspace username or password\.$/)
  }
})

test("the UI and environment use the same username and password limits", async () => {
  const { host } = await openEngineStorage(":memory:")
  try {
    const login = await openPasswordLogin(host, { token })
    const invalid = [
      [" ", password], ["a".repeat(81), password], ["name\n", password], ["na\u0085me", password],
      [name, "a".repeat(14)], [name, " ".repeat(15)], [name, "a".repeat(257)],
      [name, name], [name, token], [name, password + "\ud800"],
    ]
    await Promise.all(invalid.map(async ([username, value]) => {
      expect(() => parsePasswordEnv({
        DUCC_USERNAME: username, DUCC_PASSWORD: value, DUCC_TOKEN: token,
      })).toThrow(InvalidPassword)
      await expect(login.save(username, value)).rejects.toThrow(InvalidPassword)
    }))
    expect(login.source()).toBe("unset")
    expect(login.username()).toBeUndefined()
    expect(await login.verify(name, password)).toBe(false)
    const username = "🦆".repeat(80)
    const maximum = "🦆".repeat(256)
    await login.save("  " + username, maximum)
    expect(await login.verify(username, maximum)).toBe(true)
    const minimum = " " + "a".repeat(14)
    await login.save(name, minimum)
    expect(await login.verify("  " + name, minimum)).toBe(true)
    expect(await login.verify(name, minimum.trim())).toBe(false)
  } finally {
    await host.close()
  }
})

test("embedded NULs participate in the entire Argon2id credential", async () => {
  const { host } = await openEngineStorage(":memory:")
  try {
    const login = await openPasswordLogin(host, { token })
    const full = password + "\0" + crypto.randomUUID()
    await login.save(name, full)
    const restored = await openPasswordLogin(host, { token })
    expect(await restored.verify(name, full)).toBe(true)
    expect(await restored.verify(name, password)).toBe(false)
    expect(await restored.verify(name, full + "x")).toBe(false)
  } finally {
    await host.close()
  }
})

test("environment and disabled mode preserve the saved login and reject changes", async () => {
  const { host } = await openEngineStorage(":memory:")
  try {
    const login = await openPasswordLogin(host, { token })
    const saved = crypto.randomUUID()
    await login.save("Original", saved)
    const [env, disabled] = await Promise.all([
      openPasswordLogin(host, { token, credentials }),
      openPasswordLogin(host, { token, disabled: true }),
    ])
    expect(env.source()).toBe("environment")
    expect(env.username()).toBe(name)
    expect(await env.verify(name, password)).toBe(true)
    expect(await env.verify("Original", saved)).toBe(false)
    expect(disabled.source()).toBe("disabled")
    expect(disabled.username()).toBeUndefined()
    expect(await disabled.verify("Original", saved)).toBe(false)
    await Promise.all([env, disabled].map(async managed => {
      await expect(managed.save(name, password)).rejects.toThrow()
      await expect(managed.remove()).rejects.toThrow()
    }))
    await expect(openPasswordLogin(host, { token: password, credentials })).rejects.toThrow(InvalidPassword)
    const restored = await openPasswordLogin(host, { token })
    expect(restored.source()).toBe("saved")
    expect(restored.username()).toBe("Original")
    expect(await restored.verify("Original", saved)).toBe(true)
  } finally {
    await host.close()
  }
})

test("a failed change leaves the last committed login active", async () => {
  const { host } = await openEngineStorage(":memory:")
  try {
    const login = await openPasswordLogin(host, { token })
    await login.save(name, password)
    await host.exec("DROP TABLE ducc_password_login")
    await expect(login.save("Replacement", crypto.randomUUID())).rejects.toThrow()
    await expect(login.remove()).rejects.toThrow()
    expect(login.username()).toBe(name)
    expect(await login.verify(name, password)).toBe(true)
  } finally {
    await host.close()
  }
})

async function saveAndReplace(host: HostExecutor) {
  const login = await openPasswordLogin(host, { token })
  await login.save(name, password)
  const rows = () => host.all<{ password_hash: string }>("SELECT * FROM ducc_password_login")
  const [first] = await rows()
  expect(first.password_hash.startsWith("$argon2id$")).toBe(true)
  expect(JSON.stringify(first).includes(password)).toBe(false)
  await login.save("Replacement", password)
  const changed = await rows()
  expect(changed).toHaveLength(1)
  expect(changed[0].password_hash === first.password_hash).toBe(false)
}

async function restoreAndRemove(host: HostExecutor) {
  const login = await openPasswordLogin(host, { token })
  expect(login.username()).toBe("Replacement")
  expect(await login.verify(name, password)).toBe(false)
  expect(await login.verify("Replacement", crypto.randomUUID())).toBe(false)
  expect(await login.verify("Replacement", password)).toBe(true)
  const rotated = await openPasswordLogin(host, { token: password })
  expect(await rotated.verify("Replacement", password)).toBe(false)
  await login.remove()
  expect(await login.verify("Replacement", password)).toBe(false)
  expect((await openPasswordLogin(host, { token })).source()).toBe("unset")
  expect(await host.all("SELECT * FROM ducc_password_login")).toHaveLength(0)
}

test("saving replaces a single salted hash and removal survives reopening", async () => {
  const { host } = await openEngineStorage(":memory:")
  try {
    await saveAndReplace(host)
    await restoreAndRemove(host)
  } finally {
    await host.close()
  }
})

test("a successful verification cannot revive a login removed while hashing", async () => {
  const { host } = await openEngineStorage(":memory:")
  try {
    const login = await openPasswordLogin(host, { token })
    await login.save(name, password)
    const started = Promise.withResolvers<boolean>()
    using verify = spyOn(Bun.password, "verify").mockImplementationOnce(() => started.promise)
    const pending = login.verify(name, password)
    expect(verify).toHaveBeenCalledTimes(1)
    await login.remove()
    started.resolve(true)
    expect(await pending).toBe(false)
  } finally {
    await host.close()
  }
})

const database = process.env.DUCC_TEST_POSTGRES_URL

test.skipIf(!database)("PostgreSQL restores the password after a restart without an encryption key", async () => {
  const fixture = await postgresFixture(database!)
  let db: Awaited<ReturnType<typeof openPostgresStorage>> | undefined
  try {
    db = await openPostgresStorage(fixture.url)
    await saveAndReplace(db.host)
    await db.host.close()
    db = await openPostgresStorage(fixture.url)
    await restoreAndRemove(db.host)
  } finally {
    await db?.host.close()
    await fixture.close()
  }
}, 20_000)
