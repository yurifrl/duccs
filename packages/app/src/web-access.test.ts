import { expect, setSystemTime, test } from "bun:test"
import { randomBytes } from "node:crypto"
import { SQL } from "bun"
import { connectLink, deploymentTransport, type SocketLike } from "@duck/client"
import { webSessionReply } from "@duck/contracts"
import { createLogger } from "@duck/core"
import { postgresFixture, scripted } from "@duck/engine-pi/testing"
import { productionOptions, startProduction } from "./production"
import { webAccess } from "./web-access"

const token = randomBytes(32).toString("hex")
const client = {
  clientId: "12345-example.apps.googleusercontent.com", clientSecret: crypto.randomUUID(),
  allowedEmails: ["owner@example.org"],
}
const loginOrigin = "https://ducc.example.org"
const request = (path: string, headers: Record<string, string> = {}, body?: unknown) =>
  new Request(loginOrigin + "/auth/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      host: new URL(loginOrigin).host,
      ...(body ? { origin: loginOrigin, "content-type": "application/json" } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  })

function getCookie(response: Response, name: string) {
  const value = response.headers.getSetCookie().find(c => c.includes("ducc-" + name + "="))
  if (!value) throw new Error("Expected " + name + " cookie")
  for (const attr of ["HttpOnly", "SameSite=Lax", "Path=/"]) expect(value).toContain(attr)
  return value.split(";")[0]!
}

function callback(login: Response, code = "ok") {
  const destination = new URL(login.headers.get("location")!)
  expect(destination.origin).toBe("https://accounts.google.com")
  expect(destination.href).not.toContain(client.clientSecret)
  expect(destination.href).not.toContain(token)
  const state = destination.searchParams.get("state")
  expect(state).toBeTruthy()
  return "callback?code=" + code + "&state=" + state
}

const publicSession = { mode: "token", authenticated: false, password: false, google: false }
const store = { saved: undefined, async install(_value: string) {}, async remove() {} }
type Send = (path: string, headers?: Record<string, string>, body?: unknown) => Promise<Response>

function clientFor(access: ReturnType<typeof webAccess>): Send {
  return (path, headers, body) => access.respond(request(path, headers, body), loginOrigin)
}

async function signIn(send: Send) {
  const response = await send("token", {}, { token })
  expect(response.status).toBe(204)
  expect(response.headers.get("set-cookie")).toContain("Secure")
  const cookie = getCookie(response, "session")
  expect(cookie.startsWith("__Host-ducc-")).toBe(true)
  const session = webSessionReply.parse(await (await send("session", { cookie })).json())
  if (!session.authenticated) throw new Error("Session missing")
  expect(session.method).toBe("token")
  expect(session.token).not.toBe(token)
  expect(cookie).not.toContain(session.token)
  return { session, headers: { cookie, "x-ducc-session": session.token } }
}

test("only a session-bound token operator can manage access, and expiry revokes open sockets", async () => {
  const access = webAccess({ token, store })
  const send = clientFor(access)
  try {
    const before = await send("session")
    expect(before.headers.get("cache-control")).toBe("no-store")
    expect(await before.json()).toEqual(publicSession)
    expect((await send("login")).headers.get("location")).toBe("/?auth=failed")
    expect((await send("token", { origin: "https://untrusted.example.org" }, { token })).status).toBe(403)
    expect((await send("token", { host: "untrusted.example.org" }, { token })).status).toBe(403)
    expect((await send("token", { "content-type": "text/plain" }, { token })).status).toBe(400)
    expect((await send("token", {}, { token: "wrong" })).status).toBe(401)
    expect((await send("setup", {}, { ...client, token })).status).toBe(403)
    expect(access.authorize(request("", { origin: loginOrigin }), loginOrigin)).toBeUndefined()
    const { session, headers } = await signIn(send)
    const { cookie } = headers
    expect(session.settings).toEqual({ password: "disabled", google: "unset" })
    expect((await send("setup", { cookie }, client)).status).toBe(403)
    expect((await send("setup", { cookie, "x-ducc-session": token }, client)).status).toBe(403)
    expect((await send("setup", headers, { ...client, allowedEmails: ["*"] })).status).toBe(400)
    expect((await send("setup", headers, { ...client, clientId: "x".repeat(34000) })).status).toBe(400)
    const grant = access.authorize(request("", { origin: loginOrigin, cookie }), loginOrigin)
    expect(grant?.token).toBe(session.token)
    expect(grant?.surface).toBe("web")
    expect(access.authorize(request("", { origin: "null", cookie }), loginOrigin)).toBeUndefined()
    expect(access.authorize(request("", { origin: "https://attacker.example.org", cookie }), loginOrigin)).toBeUndefined()
    expect(access.authorize(request("", { cookie }), loginOrigin)).toEqual({ surface: "cli", token })
    expect((await send("logout", { ...headers, origin: "https://bad.example.org" }, {})).status).toBe(403)
    const other = await signIn(send)
    await send("logout", { ...other.headers, cookie }, {})
    expect(grant?.lifetime?.aborted).toBe(false)
    setSystemTime(Date.now() + 13 * 60 * 60 * 1000)
    expect(access.authorize(request("", { origin: loginOrigin, cookie }), loginOrigin)).toBeUndefined()
    expect(grant?.lifetime?.aborted).toBe(true)
  } finally {
    setSystemTime()
    access.close()
  }
})

async function stage(send: Send, operator: Awaited<ReturnType<typeof signIn>>) {
  const posted = await send("setup", operator.headers, client)
  expect(await posted.json()).toEqual({ ok: true })
  const cookie = operator.headers.cookie + "; " + getCookie(posted, "login")
  const login = await send("login", { cookie })
  expect(new URL(login.headers.get("location")!).searchParams.get("redirect_uri")).toBe(loginOrigin + "/auth/callback")
  return { cookie, login }
}

test("only an allowed Google callback in the initiating operator session can enable sign-in", async () => {
  const installed: string[] = []
  const access = webAccess({
    token, store: { ...store, async install(value) { installed.push(value) } },
    identify: async (_, code) => code === "ok" ? "owner@example.org" : "other@example.org",
  })
  const send = clientFor(access)
  try {
    const operator = await signIn(send)
    const [denied, owner, other] = await Promise.all([stage(send, operator), stage(send, operator), stage(send, operator)])
    const unrelated = await signIn(send)
    for (const result of await Promise.all([
      send(callback(denied.login, "denied"), { cookie: denied.cookie }),
      send(callback(owner.login)),
      send(callback(owner.login), { cookie: owner.cookie.replace(operator.headers.cookie, unrelated.headers.cookie) }),
      send("callback?code=ok&state=wrong", { cookie: owner.cookie }),
    ])) {
      expect(result.headers.get("location")).toBe("/?auth=failed")
    }
    expect(installed.length).toBe(0)
    const response = await send(callback(owner.login), { cookie: owner.cookie })
    expect(response.headers.get("location")).toBe("/")
    expect(response.headers.getSetCookie().join("")).not.toContain("ducc-session")
    expect(installed).toEqual([JSON.stringify(client)])
    expect((await send(callback(owner.login), { cookie: owner.cookie })).headers.get("location")).toBe("/?auth=failed")
    expect((await send(callback(other.login), { cookie: other.cookie })).headers.get("location")).toBe("/?auth=failed")
    expect((await send("setup", operator.headers, client)).status).toBe(409)
    expect(installed.length).toBe(1)
    expect(await (await send("session", operator.headers)).json()).toMatchObject({
      method: "token", google: true, settings: { google: "saved" },
    })
    const login = await send("login")
    const signedIn = await send(callback(login), { cookie: getCookie(login, "login") })
    const cookie = getCookie(signedIn, "session")
    const session = webSessionReply.parse(await (await send("session", { cookie })).json())
    if (!session.authenticated) throw new Error("Missing Google session")
    expect(session).toMatchObject({ method: "google", identity: "owner@example.org" })
    expect(session.settings).toBeUndefined()
    expect((await send("google/remove", { cookie, "x-ducc-session": session.token }, {})).status).toBe(403)
    const socket = access.authorize(request("", { origin: loginOrigin, cookie }), loginOrigin)
    expect((await send("google/remove", operator.headers, {})).status).toBe(204)
    expect(socket?.lifetime?.aborted).toBe(true)
    expect(await (await send("session", { cookie })).json()).toEqual(publicSession)
  } finally {
    access.close()
  }
})

test("malformed stored Google credentials fail closed, and failed verification never writes a session", async () => {
  expect(() => webAccess({ token, store: { ...store, saved: "malformed" } })).toThrow("Stored Google")
  const access = webAccess({
    token, store: { ...store, async install() { throw new Error(client.clientSecret) } },
    identify: async () => "owner@example.org",
  })
  const send = clientFor(access)
  try {
    const operator = await signIn(send)
    const { cookie, login } = await stage(send, operator)
    const refused = await send(callback(login), { cookie })
    expect(refused.headers.get("location")).toBe("/?auth=failed")
    expect(refused.headers.get("set-cookie")).not.toContain("ducc-session")
    expect(await refused.text()).toBe("")
    expect(await (await send("session", operator.headers)).json()).toMatchObject({ google: false })
    await stage(send, operator)
  } finally {
    access.close()
  }
})

const examplePassword = {
  source: () => "saved" as const, username: () => "editor",
  async save() {}, async remove() {}, async verify() { return false },
}
const account = { username: "editor", password: crypto.randomUUID() }

test("a delayed password check cannot overwrite a replacement login or revive a logged-out session", async () => {
  for (const replacement of ["token", "logout"] as const) {
    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<boolean>()
    const access = webAccess({ token, password: {
      ...examplePassword, verify: () => { started.resolve(); return release.promise },
    } })
    const send = clientFor(access)
    try {
      const headers = replacement === "token"
        ? { cookie: getCookie(await send("session"), "session") }
        : (await signIn(send)).headers
      const delayed = send("password", headers, account)
      await started.promise
      expect((await send(replacement, headers, replacement === "token" ? { token } : {})).status).toBe(204)
      release.resolve(true)
      const refused = await delayed
      expect(refused.status).toBe(409)
      expect(refused.headers.has("set-cookie")).toBe(false)
    } finally {
      release.resolve(false)
      access.close()
    }
  }
})

test("concurrent password edits conflict and a changed password invalidates in-flight verification", async () => {
  const verifying = Promise.withResolvers<void>()
  const saving = Promise.withResolvers<void>()
  const verified = Promise.withResolvers<boolean>()
  const saved = Promise.withResolvers<void>()
  const access = webAccess({ token, password: {
    ...examplePassword, verify: () => { verifying.resolve(); return verified.promise },
    save: () => { saving.resolve(); return saved.promise },
  } })
  const send = clientFor(access)
  try {
    const operator = await signIn(send)
    const delayed = send("password", {}, account)
    await verifying.promise
    const savingPassword = send("password/save", operator.headers, account)
    await saving.promise
    expect((await send("password/remove", operator.headers, {})).status).toBe(409)
    saved.resolve()
    expect((await savingPassword).status).toBe(204)
    verified.resolve(true)
    expect((await delayed).status).toBe(401)
  } finally {
    saved.resolve()
    verified.resolve(false)
    access.close()
  }
})

test("a replacement login supersedes an in-flight Google exchange without clearing the new cookie", async () => {
  const started = Promise.withResolvers<void>()
  const email = Promise.withResolvers<string>()
  const access = webAccess({ token, google: client, identify: () => { started.resolve(); return email.promise } })
  const send = clientFor(access)
  try {
    const login = await send("login")
    const cookie = getCookie(login, "login")
    const delayed = send(callback(login), { cookie })
    await started.promise
    const replacement = await send("token", { cookie }, { token })
    expect(replacement.status).toBe(204)
    email.resolve("owner@example.org")
    const refused = await delayed
    expect(refused.headers.get("location")).toBe("/?auth=failed")
    expect(refused.headers.has("set-cookie")).toBe(false)
    expect(await (await send("session", { cookie: getCookie(replacement, "session") })).json())
      .toMatchObject({ method: "token", settings: { google: "environment" } })
  } finally {
    email.resolve("")
    access.close()
  }
})

test("password throttling bounds both concurrency and failures, and leaves token recovery available", async () => {
  const barrier = Promise.withResolvers<boolean>()
  const full = Promise.withResolvers<void>()
  let calls = 0
  const access = webAccess({ token, password: {
    ...examplePassword, verify: () => {
      if (++calls === 2) full.resolve()
      return barrier.promise
    },
  } })
  const send = clientFor(access)
  try {
    const pending = Promise.all([send("password", {}, account), send("password", {}, account)])
    await full.promise
    expect((await send("password", {}, account)).status).toBe(429)
    barrier.resolve(false)
    const failed = await pending
    expect(failed.every(r => r.status === 401)).toBe(true)
    for (let i = 0; i < 5; i++) {
      const pair = await Promise.all([send("password", {}, account), send("password", {}, account)])
      expect(pair.every(r => r.status === 401)).toBe(true)
    }
    const throttled = await send("password", { "x-forwarded-for": "127.0.0.1" }, account)
    expect(throttled.status).toBe(429)
    expect(throttled.headers.get("retry-after")).toBe("60")
    await signIn(send)
    setSystemTime(Date.now() + 61_000)
    expect((await send("password", {}, account)).status).toBe(401)
  } finally {
    barrier.resolve(false)
    setSystemTime()
    access.close()
  }
})

const database = process.env.DUCC_TEST_POSTGRES_URL
const BrowserSocket = WebSocket as unknown as new (url: string, options: Bun.WebSocketOptions) => SocketLike

test.skipIf(!database)("production enforces cookie and socket binding, logout, CLI access and encrypted restart", async () => {
  const fixture = await postgresFixture(database!)
  const sql = new SQL(fixture.url)
  const key = randomBytes(32).toString("hex")
  const { models } = scripted()
  const id = "a".repeat(64)
  const build = {
    appVersion: "1.0.0", bundled: [],
    release: { id, files: [new File(["<head></head>"], id + "/index.html")] },
  }
  const open = (env: Record<string, string> = {}) => startProduction(build, {
    ...productionOptions({
      DATABASE_URL: fixture.url, DUCC_PORT: "0", DUCC_TOKEN: token, DUCC_SECRETS_KEY: key, ...env,
    }),
    identify: async () => "owner@example.org", log: createLogger({ sink() {} }), models,
  })
  let app: Awaited<ReturnType<typeof open>> | undefined
  try {
    app = await open()
    const origin = app.host.origin
    const get = (path: string, cookie = "") => fetch(origin + "/auth/" + path, { redirect: "manual", headers: { cookie } })
    const post = (path: string, body: unknown, cookie = "", session = "") => fetch(origin + "/auth/" + path, {
      method: "POST", body: JSON.stringify(body), headers: { origin, cookie, "x-ducc-session": session, "content-type": "application/json" },
    })
    expect(await (await fetch(origin)).text()).toContain('data-auth="token"')
    expect((await fetch(origin + "/healthz")).status).toBe(200)
    expect((await fetch(origin + "/readyz")).status).toBe(200)
    const browser = (cookie: string, value: string, from = origin, closed = () => {}) =>
      connectLink({
        ...deploymentTransport(origin, value), reconnect: false,
        socket: url => new BrowserSocket(url, { headers: { Origin: from, Cookie: cookie } }),
      }, "web", undefined, closed)
    const operator = deploymentTransport(origin, token)
    await expect(browser("", token)).rejects.toThrow()
    await expect(connectLink({ ...operator, reconnect: false }, "web")).rejects.toThrow()
    const cli = await connectLink({ ...operator, reconnect: false }, "cli")
    try {
      expect((await cli.request("duck.list", {})).ok).toBe(true)
    } finally {
      cli.close()
    }
    const cookie = getCookie(await post("token", { token }), "session")
    const session = webSessionReply.parse(await (await get("session", cookie)).json())
    if (!session.authenticated) throw new Error("Token did not establish a session")
    const manage = (path: string, body: unknown) => post(path, body, cookie, session.token)
    const account = { username: "editor", password: crypto.randomUUID() }
    expect((await manage("password/save", account)).status).toBe(204)
    const pwCookie = getCookie(await post("password", account), "session")
    const pw = webSessionReply.parse(await (await get("session", pwCookie)).json())
    if (!pw.authenticated) throw new Error("Password did not establish a session")
    expect(pw.method).toBe("password")
    expect(pw.settings).toBeUndefined()
    expect((await post("password/remove", {}, pwCookie, pw.token)).status).toBe(403)
    expect((await post("setup", client, pwCookie, pw.token)).status).toBe(403)
    const ended = Promise.withResolvers<void>()
    const pwLink = await browser(pwCookie, pw.token, origin, ended.resolve)
    try {
      expect((await pwLink.request("settings.get", {})).ok).toBe(true)
      expect((await manage("password/save", { ...account, password: crypto.randomUUID() })).status).toBe(204)
      await ended.promise
      expect((await post("password", account)).status).toBe(401)
      expect(await (await get("session", pwCookie)).json()).toMatchObject({ authenticated: false })
      expect((await manage("password/remove", {})).status).toBe(204)
    } finally {
      pwLink.close()
    }
    const setups = await Promise.all([manage("setup", client), manage("setup", client)])
    const cookies = setups.map(posted => cookie + "; " + getCookie(posted, "login"))
    expect(await sql`SELECT * FROM ducc_sign_in`).toHaveLength(0)
    const results = await Promise.all(cookies.map(async cookie => get(callback(await get("login", cookie)), cookie)))
    const accepted = results.filter(response => response.headers.get("location") === "/")
    expect(accepted).toHaveLength(1)
    const rows = await sql`SELECT sealed FROM ducc_sign_in`
    expect(rows).toHaveLength(1)
    expect(Buffer.from(rows[0].sealed).includes(client.clientSecret)).toBe(false)
    expect(await sql`SELECT * FROM ducc_provider_secrets`).toHaveLength(0)
    expect(session.token).toBeTruthy()
    await expect(browser(cookie, token)).rejects.toThrow()
    await expect(browser("", session.token)).rejects.toThrow()
    await expect(browser(cookie, session.token, "https://other.example.org")).rejects.toThrow()
    const disconnected = Promise.withResolvers<void>()
    const web = await browser(cookie, session.token, origin, disconnected.resolve)
    try {
      expect((await web.request("settings.get", {})).ok).toBe(true)
      expect((await manage("logout", {})).status).toBe(204)
      await disconnected.promise
      expect(await (await get("session", cookie)).json()).toEqual({ ...publicSession, google: true })
      await expect(browser(cookie, session.token)).rejects.toThrow()
    } finally {
      web.close()
    }
    await app.stop()
    app = await open({ DUCC_AUTH_MODE: "token" })
    expect(await (await fetch(app.url + "/auth/session")).json()).toEqual(publicSession)
    await app.stop()
    await expect(open({ DUCC_SECRETS_KEY: randomBytes(32).toString("hex") })).rejects.toThrow("Cannot open")
    app = await open()
    expect(app.url).toBe(app.host.origin)
    expect(await (await fetch(app.url)).text()).toContain('data-auth="token"')
    expect(await (await fetch(app.url + "/auth/session")).json()).toEqual({ ...publicSession, google: true })
    const login = await fetch(app.url + "/auth/login", { redirect: "manual" })
    expect(new URL(login.headers.get("location")!).searchParams.get("client_id")).toBe(client.clientId)
  } finally {
    try {
      await app?.stop()
      await sql.close()
    } finally {
      await fixture.close()
    }
  }
}, 30_000)
