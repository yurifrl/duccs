import type { LoginSource } from "@duck/contracts"
import { type Browser, type Session, type browserSessions, cookie, matches, random, setCookie } from "./browser-sessions"
import {
  googleIdentity, googleLogin, parseGoogle, type GoogleChallenge, type GoogleConfiguration, type Identify,
} from "./google-identity"
import type { openSignInStore } from "./postgres-secrets"

const loginSeconds = 10 * 60

interface Attempt {
  challenge: GoogleChallenge
  expires: number
  operator?: Session
  prior?: Session
  phase: "staged" | "started" | "exchanging"
}

export interface GoogleOptions {
  google?: GoogleConfiguration
  store?: Awaited<ReturnType<typeof openSignInStore>>
  identify?: Identify
}

/** A setup attempt belongs to its initiating operator session. It never becomes
 * a sign-in option until the allowed account completes the same browser flow. */
export function googleAccess(options: GoogleOptions, sessions: ReturnType<typeof browserSessions>) {
  const { store, google, identify = googleIdentity() } = options
  let configured = google
  if (!configured && store?.saved !== undefined) {
    try {
      configured = parseGoogle(JSON.parse(store.saved))
    } catch {
      throw new Error("Stored Google sign-in configuration is invalid.")
    }
  }
  const source = (): LoginSource => google ? "environment" : configured ? "saved" : store ? "unset" : "disabled"
  const attempts = new Map<string, Attempt>()
  let changing = false
  let closed = false
  const cleanup = setInterval(() => {
    const now = Date.now()
    for (const [id, login] of attempts) {
      if (login.expires <= now || login.operator?.lifetime.signal.aborted) attempts.delete(id)
    }
  }, 60_000)
  cleanup.unref()

  function attempt({ request, origin, headers }: Browser, client: GoogleConfiguration, operator?: Session) {
    attempts.delete(cookie(request, origin, "login"))
    if (attempts.size >= 1024) return
    const id = random()
    const login: Attempt = {
      challenge: { client, redirect: origin + "/auth/callback", state: random(), nonce: random(), verifier: random() },
      expires: Date.now() + loginSeconds * 1000, operator, prior: sessions.active(request, origin), phase: "staged",
    }
    attempts.set(id, login)
    setCookie(headers, origin, "login", id, loginSeconds)
    return login
  }

  function valid(login: Attempt, { request, origin }: Browser) {
    if (closed || changing || login.expires <= Date.now()) return false
    if (sessions.active(request, origin) !== login.prior) return false
    return login.operator ? !configured : configured === login.challenge.client
  }

  function cancel({ request, origin, headers }: Browser) {
    const id = cookie(request, origin, "login")
    if (!id) return
    attempts.delete(id)
    setCookie(headers, origin, "login", "", 0)
  }

  return {
    source,
    enabled: () => !!configured,
    cancel,
    stage(browser: Browser, operator: Session, input: unknown) {
      if (operator.method !== "token" || source() !== "unset" || changing) return 409
      try {
        return attempt(browser, parseGoogle(input), operator) ? 200 : 429
      } catch {
        return 400
      }
    },
    start(browser: Browser) {
      const { request, origin } = browser
      const login = configured ? attempt(browser, configured) : attempts.get(cookie(request, origin, "login"))
      if (!login || login.phase !== "staged" || !valid(login, browser)) return
      login.phase = "started"
      return googleLogin(login.challenge)
    },
    async finish(browser: Browser, query: URLSearchParams) {
      const { request, origin } = browser
      const id = cookie(request, origin, "login")
      const login = attempts.get(id)
      if (login?.phase !== "started" || !valid(login, browser) || !matches(query.get("state"), login.challenge.state)) {
        return false
      }
      // Consume the callback before exchanging the code. A logout or configuration
      // change can still cancel an exchange while it is waiting for Google.
      login.phase = "exchanging"
      const code = query.get("code")
      try {
        if (!code || query.has("error")) return false
        const email = await identify(login.challenge, code)
        const { client } = login.challenge
        if (attempts.get(id) !== login || !valid(login, browser) || !client.allowedEmails.includes(email)) return false
        if (!login.operator) return sessions.issue(browser, "google", email)
        if (!store) return false
        changing = true
        try {
          await store.install(JSON.stringify(client))
          configured = client
          attempts.clear()
          return true
        } finally {
          changing = false
        }
      } catch {
        return false
      } finally {
        // A replacement attempt owns the browser cookie once this one has been displaced.
        if (attempts.get(id) === login) cancel(browser)
      }
    },
    async remove() {
      if (!store || source() !== "saved" || changing) return 409
      changing = true
      try {
        await store.remove()
        configured = undefined
        attempts.clear()
        sessions.revokeMethod("google")
        return 204
      } finally {
        changing = false
      }
    },
    close() {
      closed = true
      clearInterval(cleanup)
      attempts.clear()
    },
  }
}
