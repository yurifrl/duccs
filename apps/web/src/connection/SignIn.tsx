import { loginName } from "@duck/contracts"
import { useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from "react"

import { useAuthSubmit } from "./use-auth-submit"

type Method = "token" | "password"
export type SignInRequest = (method: Method, body: { token: string } | { username: string; password: string }, signal: AbortSignal) => Promise<number>

const unavailable = "Couldn’t sign in. Check your connection and try again."

/** The deployment token and password only live in the active form and its same-origin POST. */
export function SignIn({ password, google, localToken, notice, submit }: {
  password: boolean
  google: boolean
  localToken: RefObject<string>
  notice?: string
  submit: SignInRequest
}) {
  const [method, setMethod] = useState<Method>("token")
  const { busy, error, setError, post } = useAuthSubmit(unavailable, notice)
  const tokenInput = useRef<HTMLInputElement>(null)

  useLayoutEffect(() => {
    if (localToken.current && tokenInput.current) {
      tokenInput.current.value = localToken.current
      localToken.current = ""
    }
  }, [localToken])

  const authenticate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    const body = method === "token"
      ? { token: String(fields.get("token") ?? "").trim() }
      : { username: loginName(String(fields.get("username") ?? "")) ?? "", password: String(fields.get("password") ?? "") }
    if (method === "token" ? !body.token : !body.username) {
      setError(method === "token" ? "Enter your server access token." : "Enter a valid username.")
      return
    }
    const status = await post(signal => submit(method, body, signal))
    if (status === undefined || status === 204) return
    if (status === 429) setError("Too many attempts. Wait a moment and try again.")
    else if (status === 401 || status === 400) {
      setError(method === "token"
        ? "Check your server access token and try again."
        : "Check your username and password, or use a server token if password sign-in is unavailable.")
    } else if (status === 403) {
      setError("Sign-in was blocked. Reopen the workspace at its original address.")
    } else setError(unavailable)
  }

  return (
    <>
      <h1 id="access-heading">Sign in to DUCCS</h1>
      {password && (
        <div role="group" aria-label="Sign-in method" className="auth-switch">
          {(["token", "password"] as const).map(option => (
            <button
              key={option} type="button" aria-pressed={method === option} disabled={busy}
              onClick={() => { setMethod(option); setError(undefined) }}
            >
              {option === "token" ? "Token" : "Password"}
            </button>
          ))}
        </div>
      )}
      <form key={method} onSubmit={authenticate} method="post" action={`/auth/${method}`} aria-busy={busy}>
        <fieldset disabled={busy}>
          {method === "token" ? (
            <label>
              Server access token
              <input name="token" type="password" ref={tokenInput} autoComplete="off" required autoFocus />
            </label>
          ) : (
            <>
              <label>
                Username
                <input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus />
              </label>
              <label>
                Password
                <input name="password" type="password" autoComplete="current-password" required />
              </label>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button type="submit">{busy ? "Signing in…" : "Sign in"}</button>
        </fieldset>
      </form>
      {google && !busy && (
        <a className="google-signin" href="/auth/login" target="_top" rel="noreferrer">Sign in with Google</a>
      )}
    </>
  )
}
