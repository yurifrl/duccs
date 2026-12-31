import { readLaunch, type Launch } from "@duck/client"
import { webSessionReply, WIRE_TOKEN_PARAM, type WebSessionReply } from "@duck/contracts"
import type { SettingsPaneProps } from "@duck/ui"
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"

import { AccessSettings, type ChangeAccess } from "./AccessSettings"
import { SignIn, type SignInRequest } from "./SignIn"

export type WebSession = NonNullable<SettingsPaneProps["account"]> & {
  openSettings: boolean
  onExpired: () => void
  onDisconnect: () => void
}

type Methods = Pick<WebSessionReply, "password" | "google">
type Access =
  | { kind: "checking" | "unavailable"; expected?: Parameters<SignInRequest>[0] }
  | { kind: "signin" | "signingOut"; methods: Methods; notice?: string }
  | { kind: "logoutFailed"; methods: Methods; token: string }
  | { kind: "connected"; methods: Methods; launch: Launch; account: Extract<WebSessionReply, { authenticated: true }> }

const expired = "Your session ended. Sign in again to continue."
const methodNames = { token: "Server token", google: "Google", password: "Password" } as const
type AuthPath = "session" | "logout" | Parameters<SignInRequest>[0] | Parameters<ChangeAccess>[0]

/** Only this origin may receive credentials. A redirect must never forward them elsewhere. */
function authRequest(path: AuthPath, signal: AbortSignal, body?: object, session?: string) {
  return fetch(`${window.location.origin}/auth/${path}`, {
    method: body ? "POST" : "GET",
    mode: "same-origin",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "origin",
    signal,
    ...(body && {
      headers: { "Content-Type": "application/json", ...(session && { "X-DUCC-Session": session }) },
      body: JSON.stringify(body),
    }),
  })
}

/** Only a verified session may mount the workspace. All connection state dies with that subtree. */
export function ServerAccess({ children }: {
  children: (launch: Launch, session: WebSession) => ReactNode
}) {
  const [access, setAccess] = useState<Access>({ kind: "checking" })
  const [failed, setFailed] = useState(() => new URL(window.location.href).searchParams.get("auth") === "failed")
  const localToken = useRef("")
  const pending = useRef<AbortController | undefined>(undefined)

  useLayoutEffect(() => {
    const url = new URL(window.location.href)
    const token = url.searchParams.get(WIRE_TOKEN_PARAM)
    if (token && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)) {
      localToken.current = token
    }
    if (url.searchParams.has(WIRE_TOKEN_PARAM) || url.searchParams.has("auth")) {
      url.searchParams.delete(WIRE_TOKEN_PARAM)
      url.searchParams.delete("auth")
      window.history.replaceState(window.history.state, "", url)
    }
  }, [])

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
      const session = response.ok && webSessionReply.parse(await response.json())
      if (!session) throw new Error("Invalid session")
      if (controller.signal.aborted) return
      if (session.authenticated) localToken.current = ""
      const methods = { password: session.password, google: session.google }
      setAccess((current) => {
        if (current.kind === "connected") {
          // A new session in another tab must not inherit this account's workspace.
          if (!session.authenticated || current.launch.token !== session.token ||
            current.account.method !== session.method || current.account.identity !== session.identity) {
            return { kind: "signin", methods, notice: expired }
          }
          // Preserving launch identity keeps the existing socket and open documents.
          return { ...current, methods, account: session }
        }
        if (current.kind === "checking" && current.expected &&
          (!session.authenticated || session.method !== current.expected)) {
          return { kind: "signin", methods, notice: "Couldn’t verify this sign-in. Allow cookies and try again." }
        }
        if (session.authenticated) {
          const launch = { ...readLaunch(window.location.origin), token: session.token, mock: false }
          return { kind: "connected", methods, launch, account: session }
        }
        return { kind: "signin", methods }
      })
    } catch {
      if (!controller.signal.aborted) {
        setAccess((current) => current.kind === "connected" ? current : { kind: "unavailable" })
      }
    } finally {
      if (pending.current === controller) pending.current = undefined
    }
  }, [])

  useEffect(() => {
    if (access.kind === "checking") void check()
    if (access.kind !== "connected") return
    window.addEventListener("focus", check)
    window.addEventListener("pageshow", check)
    return () => {
      window.removeEventListener("focus", check)
      window.removeEventListener("pageshow", check)
    }
  }, [access.kind, check])
  useEffect(() => cancelRequest, [cancelRequest])

  const expire = useCallback(() => {
    cancelRequest()
    setAccess(current => current.kind === "connected"
      ? { kind: "signin", methods: current.methods, notice: expired }
      : current)
  }, [cancelRequest])

  const signOut = async () => {
    if (access.kind !== "connected" && access.kind !== "logoutFailed") return
    const { methods } = access
    // A retry must still target this tab's session, even if another tab replaced the cookie.
    const token = access.kind === "connected" ? access.launch.token : access.token
    const retry: Access = { kind: "logoutFailed", methods, token }
    cancelRequest()
    setAccess({ kind: "signingOut", methods })
    const controller = new AbortController()
    pending.current = controller
    try {
      const response = await authRequest("logout", controller.signal, {}, token)
      if (controller.signal.aborted) return
      setFailed(false)
      setAccess(response.status === 204 ? { kind: "signin", methods } : retry)
    } catch {
      if (!controller.signal.aborted) setAccess(retry)
    } finally {
      if (pending.current === controller) pending.current = undefined
    }
  }

  if (access.kind === "connected") {
    const { account, launch } = access
    const change: ChangeAccess = async (path, body, signal) => {
      if (account.method !== "token" || !account.settings) return 403
      const response = await authRequest(path, signal, body, launch.token)
      if (!signal.aborted && [204, 401, 403, 409].includes(response.status)) {
        // A focus check started before the change may have stale settings.
        cancelRequest()
        await check()
      }
      return response.status
    }
    const method = methodNames[account.method]
    return children(launch, {
      label: account.identity ? `${method} · ${account.identity}` : method,
      openSettings: failed && account.method === "token" && !!account.settings,
      onSignOut: signOut,
      onDisconnect: check,
      onExpired: expire,
      management: account.method === "token" && account.settings
        ? <AccessSettings settings={account.settings} change={change} failed={failed} />
        : undefined,
    })
  }

  const signIn: SignInRequest = async (path, body, signal) => {
    const response = await authRequest(path, signal, body)
    if (!signal.aborted && response.status === 204) {
      setFailed(false)
      setAccess({ kind: "checking", expected: path })
    }
    return response.status
  }

  const googleFailure = access.kind === "signin" && access.methods.google
    ? "Google sign-in failed. Check your account and try again."
    : "Google sign-in is unavailable. Use another sign-in method."

  return (
    <main className="server-access">
      <section className="auth-panel" aria-labelledby="access-heading">
        <small>DUCCS · Production</small>
        {access.kind === "signin" ? (
          <SignIn
            {...access.methods}
            localToken={localToken}
            notice={access.notice ?? (failed ? googleFailure : undefined)}
            submit={signIn}
          />
        ) : access.kind === "unavailable" ? (
          <>
            <h1 id="access-heading">Can’t check your session</h1>
            <p role="alert">Check your connection and try again.</p>
            <button type="button" onClick={() => setAccess({ kind: "checking" })}>Retry</button>
          </>
        ) : access.kind === "logoutFailed" ? (
          <>
            <h1 id="access-heading">Sign out interrupted</h1>
            <p role="alert">This tab is disconnected. Retry to finish signing out of this session.</p>
            <button type="button" onClick={signOut}>Retry sign out</button>
          </>
        ) : (
          <h1 id="access-heading" role="status">{access.kind === "checking" ? "Checking your session…" : "Signing out…"}</h1>
        )}
      </section>
    </main>
  )
}
