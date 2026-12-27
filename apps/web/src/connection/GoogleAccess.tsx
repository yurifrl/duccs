import { readLaunch, type Launch } from "@duck/client"
import { WIRE_TOKEN_PARAM } from "@duck/contracts"
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { z } from "zod"
import { GoogleSetup } from "./GoogleSetup"

const sessionReply = z.object({
  mode: z.enum(["setup", "google"]),
  authenticated: z.boolean(),
  email: z.string().optional(),
  token: z.string().min(1).optional(),
  error: z.string().optional(),
})

export type GoogleSession = {
  email?: string
  onSignOut: () => void
  onExpired: () => void
  onDisconnect: () => void
}

type Access = "checking" | "unavailable" | "setup" | "signin" | "expired" | "signingOut" | "logoutFailed"
  | { launch: Launch; email?: string }

/** A redirect cannot forward credentials. Only our own origin may answer an access request. */
function authRequest(path: "session" | "setup" | "logout", signal: AbortSignal, body?: object) {
  return fetch(`${window.location.origin}/auth/${path}`, {
    method: body ? "POST" : "GET",
    mode: "same-origin",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    // Send only the origin. A stripped Origin can cause a legitimate setup or logout to be refused.
    referrerPolicy: "origin",
    signal,
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  })
}

/** Only a verified session may mount the workspace. All connection state dies with that subtree. */
export function GoogleAccess({ mode, children }: {
  mode: "setup" | "google"
  children: (launch: Launch, session: GoogleSession) => ReactNode
}) {
  const [access, setAccess] = useState<Access>("checking")
  const [failed, setFailed] = useState(() => new URL(window.location.href).searchParams.get("auth") === "failed")
  const setupCode = useRef("")
  const pending = useRef<AbortController | undefined>(undefined)

  useLayoutEffect(() => {
    const url = new URL(window.location.href)
    const token = url.searchParams.get(WIRE_TOKEN_PARAM)
    if (token && mode === "setup" && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)) {
      setupCode.current = token
    }
    if (url.searchParams.has(WIRE_TOKEN_PARAM) || url.searchParams.has("auth")) {
      url.searchParams.delete(WIRE_TOKEN_PARAM)
      url.searchParams.delete("auth")
      window.history.replaceState(window.history.state, "", url)
    }
  }, [mode])

  const cancelRequest = useCallback(() => {
    pending.current?.abort()
    pending.current = undefined
  }, [])

  const check = useCallback(async () => {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller
    try {
      const response = await authRequest("session", controller.signal)
      const session = response.ok && sessionReply.parse(await response.json())
      if (!session || session.authenticated && (!session.token || session.mode !== "google")) {
        throw new Error("Invalid session")
      }
      if (controller.signal.aborted) return
      if (session.error) setFailed(true)
      if (session.mode !== "setup") setupCode.current = ""
      setAccess((current) => {
        if (typeof current === "object") {
          // A different account in another tab must not inherit this account's workspace.
          return session.authenticated && session.token === current.launch.token ? current : "expired"
        }
        if (session.authenticated && session.token) {
          const launch = readLaunch(window.location.origin)
          return { launch: { ...launch, token: session.token, mock: false }, email: session.email }
        }
        return mode === "setup" && session.mode === "setup" ? "setup" : "signin"
      })
    } catch {
      if (!controller.signal.aborted) {
        setAccess((current) => typeof current === "object" ? current : "unavailable")
      }
    } finally {
      if (pending.current === controller) pending.current = undefined
    }
  }, [mode])

  useEffect(() => {
    if (access === "checking") void check()
    if (typeof access === "object") {
      window.addEventListener("focus", check)
      window.addEventListener("pageshow", check)
    }
    return () => {
      window.removeEventListener("focus", check)
      window.removeEventListener("pageshow", check)
    }
  }, [access, check])
  useEffect(() => cancelRequest, [cancelRequest])

  const signOut = async () => {
    cancelRequest()
    setAccess("signingOut")
    const controller = new AbortController()
    pending.current = controller
    try {
      const response = await authRequest("logout", controller.signal, {})
      if (controller.signal.aborted) return
      setFailed(false)
      setAccess(response.status === 204 ? "signin" : "logoutFailed")
    } catch {
      if (!controller.signal.aborted) setAccess("logoutFailed")
    } finally {
      if (pending.current === controller) pending.current = undefined
    }
  }

  if (typeof access === "object") {
    return children(access.launch, {
      email: access.email,
      onSignOut: signOut,
      onDisconnect: check,
      onExpired: () => {
        cancelRequest()
        setAccess("expired")
      },
    })
  }

  return (
    <main className="server-access">
      <section className={`google-access${access === "setup" ? " google-setup" : ""}`} aria-labelledby="access-heading">
        <small>DUCC · Production</small>
        {access === "checking" || access === "signingOut" ? (
          <h1 id="access-heading" role="status">{access === "checking" ? "Checking your session…" : "Signing out…"}</h1>
        ) : access === "unavailable" ? (
          <>
            <h1 id="access-heading">Can’t check your session</h1>
            <p role="alert">Check your connection and try again.</p>
            <button type="button" onClick={() => setAccess("checking")}>Retry</button>
          </>
        ) : access === "logoutFailed" ? (
          <>
            <h1 id="access-heading">Sign out interrupted</h1>
            <p role="alert">This tab is disconnected. Retry to end your session on the server.</p>
            <button type="button" onClick={signOut}>Retry sign out</button>
          </>
        ) : access === "setup" ? (
          <GoogleSetup
            code={setupCode}
            failed={failed}
            submit={(values, signal) => authRequest("setup", signal, values)}
          />
        ) : (
          <>
            <h1 id="access-heading">Sign in to DUCC</h1>
            <p>Use a Google account approved for this workspace.</p>
            {access === "expired"
              ? <p role="alert">Your session ended. Sign in again to continue.</p>
              : failed && <p role="alert">Sign-in failed. Check your Google account and try again.</p>}
            <a className="google-signin" href="/auth/login" target="_top" rel="noreferrer">Sign in with Google</a>
          </>
        )}
      </section>
    </main>
  )
}
