import type { WebSessionReply } from "@duck/contracts"
import type { WebAccess } from "@duck/plugin-web-host"
import { z } from "zod"
import { browserSessions, matches } from "./browser-sessions"
import { googleAccess, type GoogleOptions } from "./google-access"
import { InvalidPassword, type PasswordLogin } from "./password-login"

const maxInputBytes = 32 * 1024
const credentials = z.strictObject({ username: z.string(), password: z.string() })
const tokenInput = z.strictObject({ token: z.string() })
const empty = z.strictObject({})

async function readInput(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0]?.toLowerCase() !== "application/json" ||
    !request.body || Number(request.headers.get("content-length")) > maxInputBytes) return
  const reader = request.body.getReader()
  let length = 0
  const chunks: Uint8Array[] = []
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      length += chunk.value.length
      if (length > maxInputBytes) {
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

/** Bound Argon2 work across the single workspace, independent of untrusted
 * forwarded addresses. The deployment token remains available for recovery. */
function passwordAttempts() {
  const failures: number[] = []
  let pending = 0
  const limit = 12
  const window = 60_000
  return async (check: () => Promise<boolean>) => {
    const now = Date.now()
    while (failures.length && failures[0]! + window <= now) failures.shift()
    if (pending >= 2 || failures.length + pending >= limit) return 429
    pending++
    try {
      if (await check()) return 204
      failures.push(Date.now())
      return 401
    } finally {
      pending--
    }
  }
}

interface AccessOptions extends GoogleOptions {
  token: string
  password?: PasswordLogin
}

export function webAccess(options: AccessOptions): WebAccess {
  const { token, password } = options
  const sessions = browserSessions()
  const google = googleAccess(options, sessions)
  const verify = passwordAttempts()
  let changingPassword = false
  let passwordVersion = 0
  let closed = false

  async function changePassword(remove: boolean, body: unknown) {
    if (!password || changingPassword || !["unset", "saved"].includes(password.source())) return 409
    const data = credentials.safeParse(body)
    if (remove ? !empty.safeParse(body).success : !data.success) return 400
    changingPassword = true
    try {
      if (data.success) await password.save(data.data.username, data.data.password)
      else await password.remove()
      passwordVersion++
      sessions.revokeMethod("password")
      return 204
    } catch (error) {
      if (error instanceof InvalidPassword) return 400
      throw error
    } finally {
      changingPassword = false
    }
  }

  return {
    authorize(request, origin) {
      if (closed || request.headers.get("host") !== new URL(origin).host) return
      const from = request.headers.get("origin")
      if (from === null) return { surface: "cli", token }
      if (from !== origin) return
      const session = sessions.active(request, origin)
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
      const browser = { request, origin, headers }
      const result = (status: number) => {
        if (status === 429) headers.set("retry-after", "60")
        return new Response(null, { status, headers })
      }
      const redirect = (location: string) => {
        headers.set("location", location)
        return result(303)
      }
      if (closed || request.headers.get("host") !== new URL(origin).host ||
        ((request.method !== "GET" || from !== null) && from !== origin)) return result(403)
      const active = sessions.active(request, origin)
      const route = request.method + " " + url.pathname
      if (route === "GET /auth/session") {
        if (!active) sessions.prepare(browser)
        const methods = { mode: "token" as const, password: !!password?.username(), google: google.enabled() }
        const reply: WebSessionReply = active ? {
          ...methods, authenticated: true, token: active.token, method: active.method, identity: active.identity,
          settings: active.method === "token" ? {
            password: password?.source() ?? "disabled", username: password?.username(), google: google.source(),
          } : undefined,
        } : { ...methods, authenticated: false }
        return Response.json(reply, { headers })
      }
      if (route === "POST /auth/logout") {
        // A delayed sign-out must not revoke a replacement account in another tab.
        if (!active || !matches(request.headers.get("x-ducc-session"), active.token)) return result(204)
        sessions.logout(browser)
        google.cancel(browser)
        return result(204)
      }
      if (route === "GET /auth/login") return redirect(google.start(browser) ?? "/?auth=failed")
      if (route === "GET /auth/callback") {
        return redirect(await google.finish(browser, url.searchParams) ? "/" : "/?auth=failed")
      }

      try {
        if (route === "POST /auth/token" || route === "POST /auth/password") {
          const attempt = sessions.begin(browser)
          try {
            const body = await readInput(request)
            const byToken = route === "POST /auth/token"
            if (byToken) {
              const data = tokenInput.safeParse(body)
              if (!data.success) return result(400)
              if (!matches(data.data.token, token)) return result(401)
            } else {
              const data = credentials.safeParse(body)
              if (!data.success) return result(400)
              if (!password?.username()) return result(401)
              const version = passwordVersion
              const { username, password: value } = data.data
              const status = await verify(() => password.verify(username, value))
              if (status !== 204) return result(status)
              if (version !== passwordVersion || changingPassword) return result(401)
            }
            if (!attempt.valid()) return result(409)
            google.cancel(browser)
            const issued = byToken ? sessions.issue(browser, "token") : sessions.issue(browser, "password", password?.username())
            return result(issued ? 204 : 429)
          } finally {
            attempt.end()
          }
        }
        // A cookie may have been replaced by another tab while a settings
        // form was open. Require both the operator and that form's session.
        if (!active || active.method !== "token" || !matches(request.headers.get("x-ducc-session"), active.token)) {
          return result(403)
        }
        const body = await readInput(request)
        if (sessions.active(request, origin) !== active) return result(403)
        if (route === "POST /auth/password/save") return result(await changePassword(false, body))
        if (route === "POST /auth/password/remove") return result(await changePassword(true, body))
        if (route === "POST /auth/google/remove") {
          return result(empty.safeParse(body).success ? await google.remove() : 400)
        }
        if (route === "POST /auth/setup") {
          const status = google.stage(browser, active, body)
          return status === 200 ? Response.json({ ok: true }, { headers }) : result(status)
        }
        return result(404)
      } catch {
        // Never let a database or provider exception reflect credentials to a client.
        return result(503)
      }
    },
    close() {
      closed = true
      google.close()
      sessions.close()
    },
  }
}
