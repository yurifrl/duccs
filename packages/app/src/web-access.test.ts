import { expect, setSystemTime, test } from "bun:test"
import { randomBytes } from "node:crypto"
import { SQL } from "bun"
import { connectLink, deploymentTransport, type SocketLike } from "@duck/client"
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

test("setup is operator-only, bound to the browser and committed only after a verified allowed login", async () => {
  const installed: string[] = []
  const access = webAccess({
    token, store: { saved: undefined, async install(value) { installed.push(value) } },
    identify: async (_, code) => code === "ok" ? "owner@example.org" : "other@example.org",
  })!
  const send = (path: string, headers?: Record<string, string>, body?: unknown) =>
    access.respond(request(path, headers, body), loginOrigin)
  const form = { token, ...client }
  try {
    expect((await send("session")).headers.get("cache-control")).toBe("no-store")
    expect(await (await send("session")).json()).toEqual({ mode: "setup", authenticated: false })
    expect((await send("setup", { origin: "https://untrusted.example.org" }, form)).status).toBe(403)
    expect((await send("setup", { host: "untrusted.example.org" }, form)).status).toBe(403)
    expect((await send("setup", { "content-type": "text/plain" }, form)).status).toBe(400)
    expect((await send("setup", {}, { ...form, token: "wrong" })).status).toBe(403)
    expect((await send("setup", {}, { ...form, allowedEmails: ["*"] })).status).toBe(400)
    expect((await send("setup", {}, { ...form, clientId: "x".repeat(34000) })).status).toBe(400)
    expect(access.authorize(request("", { origin: loginOrigin }), loginOrigin)).toBeUndefined()
    const stage = async () => {
      const posted = await send("setup", {}, form)
      expect(await posted.json()).toEqual({ ok: true })
      const cookie = getCookie(posted, "login")
      expect(cookie.startsWith("__Host-ducc-")).toBe(true)
      expect(posted.headers.get("set-cookie")).toContain("Secure")
      const login = await send("login", { cookie })
      expect(new URL(login.headers.get("location")!).searchParams.get("redirect_uri")).toBe(loginOrigin + "/auth/callback")
      return { cookie, login }
    }
    const [denied, owner, other] = await Promise.all([stage(), stage(), stage()])
    for (const result of await Promise.all([
      send(callback(denied.login, "denied"), { cookie: denied.cookie }),
      send(callback(owner.login)),
      send("callback?code=ok&state=wrong", { cookie: owner.cookie }),
    ])) {
      expect(result.headers.get("location")).toBe("/?auth=failed")
    }
    expect(installed.length).toBe(0)
    const response = await send(callback(owner.login), { cookie: owner.cookie })
    expect(response.headers.get("location")).toBe("/")
    expect(installed).toEqual([JSON.stringify(client)])
    expect((await send(callback(owner.login), { cookie: owner.cookie })).headers.get("location")).toBe("/?auth=failed")
    expect((await send(callback(other.login), { cookie: other.cookie })).headers.get("location")).toBe("/?auth=failed")
    expect((await send("setup", {}, form)).status).toBe(409)
    expect(installed.length).toBe(1)
    const cookie = getCookie(response, "session")
    const session = await (await send("session", { cookie })).json() as { token: string }
    expect(session).toMatchObject({ mode: "google", authenticated: true, email: "owner@example.org" })
    expect(session.token).not.toBe(token)
    expect(cookie).not.toContain(session.token)
    const grant = access.authorize(request("", { origin: loginOrigin, cookie }), loginOrigin)
    expect(grant?.token).toBe(session.token)
    expect(grant?.surface).toBe("web")
    expect(access.authorize(request("", { origin: "null", cookie }), loginOrigin)).toBeUndefined()
    expect(access.authorize(request("", { origin: "https://attacker.example.org", cookie }), loginOrigin)).toBeUndefined()
    expect(access.authorize(request("", { cookie }), loginOrigin)).toEqual({ surface: "cli", token })
    expect((await send("logout", { cookie, origin: "https://bad.example.org" }, {})).status).toBe(403)
    expect(grant?.lifetime?.aborted).toBe(false)
    setSystemTime(Date.now() + 13 * 60 * 60 * 1000)
    expect(access.authorize(request("", { origin: loginOrigin, cookie }), loginOrigin)).toBeUndefined()
    expect(grant?.lifetime?.aborted).toBe(true)
  } finally {
    setSystemTime()
    access.close()
  }
})

test("invalid stored Google configuration fails closed and cannot downgrade to a static browser token", () => {
  const store = { saved: JSON.stringify(client), async install() {} }
  expect(() => webAccess({ token, tokenOnly: true, store })).toThrow("Cannot enable token-only")
  expect(() => webAccess({ token, store: { ...store, saved: "malformed" } })).toThrow("Stored Google")
  expect(webAccess({ token, tokenOnly: true })).toBeUndefined()
})

test("a failed setup write cannot create a session or prevent the next setup attempt", async () => {
  const access = webAccess({
    token, store: { saved: undefined, async install() { throw new Error(client.clientSecret) } },
    identify: async () => "owner@example.org",
  })!
  try {
    const posted = await access.respond(request("setup", {}, { ...client, token }), loginOrigin)
    const cookie = getCookie(posted, "login")
    const login = await access.respond(request("login", { cookie }), loginOrigin)
    const refused = await access.respond(request(callback(login), { cookie }), loginOrigin)
    expect(refused.headers.get("location")).toBe("/?auth=failed")
    expect(refused.headers.get("set-cookie")).not.toContain("ducc-session")
    expect(await refused.text()).toBe("")
    expect(access.mode()).toBe("setup")
  } finally {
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
    const post = (path: string, body: unknown, cookie = "") => fetch(origin + "/auth/" + path, {
      method: "POST", body: JSON.stringify(body), headers: { origin, cookie, "content-type": "application/json" },
    })
    expect(await (await fetch(origin)).text()).toContain('data-auth="setup"')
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
    const setups = await Promise.all([post("setup", { token, ...client }), post("setup", { token, ...client })])
    const cookies = setups.map(posted => getCookie(posted, "login"))
    expect(await sql`SELECT * FROM ducc_sign_in`).toHaveLength(0)
    const results = await Promise.all(cookies.map(async cookie => get(callback(await get("login", cookie)), cookie)))
    const accepted = results.filter(response => response.headers.get("location") === "/")
    expect(accepted).toHaveLength(1)
    const cookie = getCookie(accepted[0]!, "session")
    const rows = await sql`SELECT sealed FROM ducc_sign_in`
    expect(rows).toHaveLength(1)
    expect(Buffer.from(rows[0].sealed).includes(client.clientSecret)).toBe(false)
    expect(await sql`SELECT * FROM ducc_provider_secrets`).toHaveLength(0)
    const session = await (await get("session", cookie)).json() as { token: string }
    expect(session.token).toBeTruthy()
    await expect(browser(cookie, token)).rejects.toThrow()
    await expect(browser("", session.token)).rejects.toThrow()
    await expect(browser(cookie, session.token, "https://other.example.org")).rejects.toThrow()
    const disconnected = Promise.withResolvers<void>()
    const web = await browser(cookie, session.token, origin, disconnected.resolve)
    try {
      expect((await web.request("settings.get", {})).ok).toBe(true)
      expect((await post("logout", {}, cookie)).status).toBe(204)
      await disconnected.promise
      expect(await (await get("session", cookie)).json()).toEqual({ mode: "google", authenticated: false })
      await expect(browser(cookie, session.token)).rejects.toThrow()
    } finally {
      web.close()
    }
    await app.stop()
    await expect(open({ DUCC_AUTH_MODE: "token" })).rejects.toThrow("Cannot enable token-only")
    await expect(open({ DUCC_SECRETS_KEY: randomBytes(32).toString("hex") })).rejects.toThrow("Cannot open")
    app = await open()
    expect(app.url).toBe(app.host.origin)
    expect(await (await fetch(app.url)).text()).toContain('data-auth="google"')
    expect(await (await fetch(app.url + "/auth/session")).json()).toEqual({ mode: "google", authenticated: false })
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
