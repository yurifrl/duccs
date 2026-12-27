import { randomBytes, timingSafeEqual } from "node:crypto"
import type { WebAccess } from "@duck/plugin-web-host"
import {
  googleIdentity, googleLogin, parseGoogle, type GoogleChallenge, type GoogleConfiguration, type Identify,
} from "./google-identity"

const loginSeconds = 10 * 60
const sessionSeconds = 12 * 60 * 60
const maxSetupBytes = 32 * 1024
const random = () => randomBytes(32).toString("base64url")

interface Installation {
  saved: string | undefined
  install(value: string): Promise<void>
}

interface Session {
  email: string
  token: string
  lifetime: AbortController
}

function cookieName(origin: string, name: string) {
  return (origin.startsWith("https:") ? "__Host-" : "") + "ducc-" + name
}

function cookie(request: Request, origin: string, name: string) {
  const start = cookieName(origin, name) + "="
  return request.headers.get("cookie")?.split(";").map(pair => pair.trim())
    .find(pair => pair.startsWith(start))?.slice(start.length) ?? ""
}

function setCookie(headers: Headers, origin: string, name: string, value: string, seconds: number) {
  const secure = origin.startsWith("https:") ? "; Secure" : ""
  headers.append("set-cookie", cookieName(origin, name) + "=" + value +
    "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + seconds + secure)
}

function matches(value: unknown, token: string) {
  if (typeof value !== "string") return false
  const presented = Buffer.from(value)
  const expected = Buffer.from(token)
  return presented.length === expected.length && timingSafeEqual(presented, expected)
}

async function setupInput(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0]?.toLowerCase() !== "application/json" ||
    !request.body || Number(request.headers.get("content-length")) > maxSetupBytes) return
  const reader = request.body.getReader()
  let length = 0
  const chunks: Uint8Array[] = []
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      length += chunk.value.length
      if (length > maxSetupBytes) {
        await reader.cancel()
        return
      }
      chunks.push(chunk.value)
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown
  } catch {
    return
  } finally {
    reader.releaseLock()
  }
}

/** Keep an authorization attempt and its verifier on this server. A separate, opaque
 * HttpOnly cookie binds the redirect to the initiating browser. */
interface Attempt {
  challenge: GoogleChallenge
  expires: number
  setup: boolean
  started: boolean
}

export function webAccess(options: {
  token: string
  tokenOnly?: boolean
  google?: GoogleConfiguration
  store?: Installation
  identify?: Identify
}): WebAccess | undefined {
  const { store, token, tokenOnly, identify = googleIdentity() } = options
  const saved = store?.saved
  if (tokenOnly && (saved !== undefined || options.google)) {
    throw new Error("Cannot enable token-only access while Google login is configured.")
  }
  let configured = options.google
  if (!configured && saved !== undefined) {
    try {
      configured = parseGoogle(JSON.parse(saved))
    } catch {
      throw new Error("Stored Google sign-in configuration is invalid.")
    }
  }
  if (tokenOnly || (!configured && !store)) return
  const attempts = new Map<string, Attempt>()
  // Release abandoned, staged setup credentials even when no further logins occur.
  const cleanup = setInterval(() => {
    const now = Date.now()
    for (const [id, login] of attempts) if (login.expires <= now) attempts.delete(id)
  }, 60_000)
  cleanup.unref()
  const sessions = new Map<string, Session & { expires: number; timer: ReturnType<typeof setTimeout> }>()
  const mode = () => configured ? "google" : "setup"
  let closed = false

  function revoke(id: string) {
    const active = sessions.get(id)
    if (!active) return
    sessions.delete(id)
    clearTimeout(active.timer)
    active.lifetime.abort()
  }

  function activeSession(request: Request, origin: string) {
    const id = cookie(request, origin, "session")
    const active = sessions.get(id)
    if (active && active.expires <= Date.now()) revoke(id)
    return sessions.get(id)
  }

  function attempt(origin: string, headers: Headers, client: GoogleConfiguration) {
    const now = Date.now()
    if (attempts.size >= 1024) return
    const id = random()
    const login: Attempt = {
      challenge: { client, redirect: origin + "/auth/callback", state: random(), nonce: random(), verifier: random() },
      expires: now + loginSeconds * 1000, setup: !configured, started: false,
    }
    attempts.set(id, login)
    setCookie(headers, origin, "login", id, loginSeconds)
    return login
  }

  return {
    mode,
    authorize(request, origin) {
      if (closed || request.headers.get("host") !== new URL(origin).host) return
      const from = request.headers.get("origin")
      if (from === null) return { surface: "cli", token }
      if (from !== origin) return
      const session = activeSession(request, origin)
      if (session) return { surface: "web", token: session.token, lifetime: session.lifetime.signal }
    },
    async respond(request, origin) {
      const url = new URL(request.url)
      const from = request.headers.get("origin")
      const headers = new Headers({
        "cache-control": "no-store", "referrer-policy": "no-referrer",
        "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
        "x-content-type-options": "nosniff",
      })
      const result = (status: number) => new Response(null, { status, headers })
      const redirect = (location: string) => {
        headers.set("location", location)
        return result(303)
      }
      const failed = () => redirect("/?auth=failed")
      if (closed || request.headers.get("host") !== new URL(origin).host ||
        ((request.method !== "GET" || from !== null) && from !== origin)) return result(403)
      const id = cookie(request, origin, "login")
      if (url.pathname === "/auth/session" && request.method === "GET") {
        const active = activeSession(request, origin)
        return Response.json(active
          ? { mode: mode(), authenticated: true, email: active.email, token: active.token }
          : { mode: mode(), authenticated: false }, { headers })
      }
      if (url.pathname === "/auth/logout" && request.method === "POST") {
        revoke(cookie(request, origin, "session"))
        attempts.delete(id)
        setCookie(headers, origin, "session", "", 0)
        setCookie(headers, origin, "login", "", 0)
        return result(204)
      }
      if (url.pathname === "/auth/setup" && request.method === "POST") {
        if (configured) return result(409)
        if (!store) return result(503)
        const body = await setupInput(request)
        if (!body || typeof body !== "object" || !("token" in body)) return result(400)
        const { token: code, ...values } = body
        if (!matches(code, token)) return result(403)
        if (configured) return result(409)
        try {
          const client = parseGoogle(values)
          attempts.delete(id)
          if (!attempt(origin, headers, client)) return result(429)
          return Response.json({ ok: true }, { headers })
        } catch {
          return result(400)
        }
      }
      if (url.pathname === "/auth/login" && request.method === "GET") {
        const login = configured ? attempt(origin, headers, configured) : attempts.get(id)
        if (!login || login.started || login.expires <= Date.now()) return failed()
        login.started = true
        return redirect(googleLogin(login.challenge))
      }
      if (url.pathname === "/auth/callback" && request.method === "GET") {
        const login = attempts.get(id)
        const code = url.searchParams.get("code")
        if (!login?.started || login.expires <= Date.now() ||
          !matches(url.searchParams.get("state"), login.challenge.state)) return failed()
        attempts.delete(id)
        setCookie(headers, origin, "login", "", 0)
        if (!code || url.searchParams.has("error")) return failed()
        try {
          const email = await identify(login.challenge, code)
          const { client } = login.challenge
          if (!client.allowedEmails.includes(email) || login.expires <= Date.now() || closed ||
            sessions.size >= 4096) return failed()
          if (login.setup) {
            if (configured || !store) return failed()
            await store.install(JSON.stringify(client))
            configured = client
            attempts.clear()
          }
          if (closed || configured !== client) return failed()
          revoke(cookie(request, origin, "session"))
          const session = random()
          const timer = setTimeout(() => revoke(session), sessionSeconds * 1000)
          timer.unref()
          sessions.set(session, {
            email, token: random(), lifetime: new AbortController(),
            expires: Date.now() + sessionSeconds * 1000, timer,
          })
          setCookie(headers, origin, "session", session, sessionSeconds)
          return redirect("/")
        } catch {
          return failed()
        }
      }
      return result(404)
    },
    close() {
      closed = true
      clearInterval(cleanup)
      attempts.clear()
      for (const id of sessions.keys()) revoke(id)
    },
  }
}
