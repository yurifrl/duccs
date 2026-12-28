import { randomBytes, timingSafeEqual } from "node:crypto"
import type { WebSessionReply } from "@duck/contracts"

const sessionSeconds = 12 * 60 * 60
export const random = () => randomBytes(32).toString("base64url")

export interface Browser {
  request: Request
  origin: string
  headers: Headers
}

export interface Session {
  method: Extract<WebSessionReply, { authenticated: true }>["method"]
  identity?: string
  token: string
  lifetime: AbortController
}

function cookieName(origin: string, name: string) {
  return (origin.startsWith("https:") ? "__Host-" : "") + "ducc-" + name
}

export function cookie(request: Request, origin: string, name: string) {
  const start = cookieName(origin, name) + "="
  return request.headers.get("cookie")?.split(";").map(pair => pair.trim())
    .find(pair => pair.startsWith(start))?.slice(start.length) ?? ""
}

export function setCookie(headers: Headers, origin: string, name: string, value: string, seconds: number) {
  const secure = origin.startsWith("https:") ? "; Secure" : ""
  headers.append("set-cookie", cookieName(origin, name) + "=" + value +
    "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + seconds + secure)
}

export function matches(value: unknown, token: string) {
  if (typeof value !== "string" || !value.isWellFormed()) return false
  const presented = Buffer.from(value)
  const expected = Buffer.from(token)
  return presented.length === expected.length && timingSafeEqual(presented, expected)
}

export function browserSessions() {
  const sessions = new Map<string, Session & { expires: number; timer: ReturnType<typeof setTimeout> }>()

  // Anonymous tabs share a short-lived cookie before login. Keep state only
  // while a credential check is in flight and rotate the ID on success.
  const pending = new Map<string, symbol>()

  function revoke(id: string) {
    pending.delete(id)
    const active = sessions.get(id)
    if (!active) return
    sessions.delete(id)
    clearTimeout(active.timer)
    active.lifetime.abort()
  }

  function active(request: Request, origin: string): Session | undefined {
    const id = cookie(request, origin, "session")
    const session = sessions.get(id)
    if (session && session.expires <= Date.now()) revoke(id)
    return sessions.get(id)
  }

  let closed = false
  return {
    active,
    prepare({ request, origin, headers }: Browser) {
      if (!cookie(request, origin, "session")) setCookie(headers, origin, "session", random(), 600)
    },
    begin({ request, origin }: Browser) {
      const id = cookie(request, origin, "session")
      const current = active(request, origin)
      const attempt = Symbol()
      if (id) pending.set(id, attempt)
      return {
        valid: () => !closed && active(request, origin) === current && (!id || pending.get(id) === attempt),
        end() {
          if (pending.get(id) === attempt) pending.delete(id)
        },
      }
    },
    issue({ request, origin, headers }: Browser, method: Session["method"], identity?: string) {
      if (closed) return false
      revoke(cookie(request, origin, "session"))
      if (sessions.size >= 4096) return false
      const id = random()
      const timer = setTimeout(() => revoke(id), sessionSeconds * 1000)
      timer.unref()
      sessions.set(id, {
        method, identity, token: random(), lifetime: new AbortController(),
        expires: Date.now() + sessionSeconds * 1000, timer,
      })
      setCookie(headers, origin, "session", id, sessionSeconds)
      return true
    },
    logout({ request, origin, headers }: Browser) {
      revoke(cookie(request, origin, "session"))
      setCookie(headers, origin, "session", "", 0)
    },
    revokeMethod(method: Session["method"]) {
      for (const [id, session] of sessions) if (session.method === method) revoke(id)
    },
    close() {
      closed = true
      pending.clear()
      for (const id of sessions.keys()) revoke(id)
    },
  }
}
