import { loginName, validPassword, type LoginSource, type WebSessionReply } from "@duck/contracts"
import { useEffect, useRef, useState, type FormEvent } from "react"

import { GoogleSetup, googleConfiguration } from "./GoogleSetup"
import { useAuthSubmit } from "./use-auth-submit"

type Settings = NonNullable<Extract<WebSessionReply, { authenticated: true }>["settings"]>
type Method = "password" | "google"
type Path = "password/save" | "password/remove" | "setup" | "google/remove"
export type ChangeAccess = (path: Path, body: object, signal: AbortSignal) => Promise<number>

const status: Record<LoginSource, string> = {
  unset: "Not configured",
  saved: "Enabled",
  environment: "Managed by the deployment environment",
  disabled: "Disabled by the deployment",
}

function newPassword(data: FormData) {
  const username = loginName(String(data.get("username") ?? ""))
  const password = String(data.get("password") ?? "")
  if (!username) return { error: "Enter a username of 1–80 characters without control characters." }
  if (!validPassword(password) || password === username) {
    return { error: "Choose a password of 15–256 characters, different from your username and server token." }
  }
  return { username, password }
}

function PasswordSetup({ username }: { username?: string }) {
  return (
    <>
      <label>
        Username
        <input
          name="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
          defaultValue={username} required autoFocus
        />
      </label>
      <label>
        New password
        <input type="password" name="password" autoComplete="new-password" aria-describedby="new-password-help" required />
      </label>
      <small id="new-password-help">Use 15–256 characters. Pick a value different from the username and server token.</small>
    </>
  )
}

const unavailable = "Couldn’t update sign-in settings. Check your connection and try again."

function changeError(code: number, method: Method) {
  if (code === 401 || code === 403) return "Sign in with the server token to manage access."
  if (code === 409) return "Access settings changed. Check the current settings before trying again."
  if (code === 400) return method === "password"
    ? "Check the username and choose a password different from the username and server token."
    : "Check the Google client ID, client secret and allowed email addresses."
  return unavailable
}

/** Only shown for token sessions. The account editor never reads back a saved credential. */
export function AccessSettings({ settings, change, failed }: {
  settings: Settings
  change: ChangeAccess
  failed: boolean
}) {
  const [editing, setEditing] = useState<{ method: Method; remove: boolean }>()
  const { busy, error, setError, post } = useAuthSubmit(unavailable)
  const [result, setResult] = useState("")
  const opener = useRef<HTMLButtonElement>(null)
  useEffect(() => setEditing(undefined), [settings.password, settings.username, settings.google])

  const close = () => {
    setEditing(undefined)
    setError("")
    opener.current?.focus()
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editing || busy) return
    const { method, remove } = editing
    const form = event.currentTarget
    const path: Path = remove ? `${method}/remove` : method === "google" ? "setup" : "password/save"
    const body = remove ? {} : (method === "google" ? googleConfiguration : newPassword)(new FormData(form))
    if ("error" in body && typeof body.error === "string") {
      setError(body.error)
      return
    }
    const code = await post(signal => change(path, body, signal))
    if (code === undefined) return
    if (code !== (path === "setup" ? 200 : 204)) {
      setError(changeError(code, method))
      return
    }
    form.reset()
    if (path === "setup") {
      window.location.replace("/auth/login")
      return
    }
    close()
    setResult(remove ? `${method === "google" ? "Google" : "Password"} sign-in removed.` : "Password saved.")
  }

  return (
    <section className="auth-panel access-settings" aria-label="Sign-in settings">
      <p>Only the server token can manage sign-in settings. Additional methods grant workspace access.</p>
      {failed && <p role="alert">Google verification failed. Check the redirect URI, credentials and allowed accounts.</p>}
      {(["password", "google"] as const).map(method => {
        const source = settings[method]
        const password = method === "password"
        const name = password ? "password" : "Google"
        const active = editing?.method === method
        const action = (label: string, remove = false) => (
          <button
            type="button" disabled={busy || !!editing && !active}
            aria-expanded={active && editing.remove === remove}
            aria-controls={active ? `edit-access-${method}` : undefined}
            onClick={event => {
              opener.current = event.currentTarget
              setError("")
              setResult("")
              setEditing({ method, remove })
            }}
          >
            {label}
          </button>
        )
        return (
          <div className="access-method" key={method}>
            <div className="access-summary">
              <div>
                <strong>{password ? "Username and password" : "Google sign-in"}</strong>
                <p>{status[source]}{password && settings.username && ` · ${settings.username}`}</p>
              </div>
              <div className="access-actions">
                {source === "unset" && action(password ? "Set password" : "Set up Google")}
                {source === "saved" && password && action("Change password")}
                {source === "saved" && action(`Remove ${name}`, true)}
              </div>
            </div>
            {active && (
              <form
                id={`edit-access-${method}`} key={String(editing.remove)}
                onSubmit={save} method="post" aria-busy={busy}
                onKeyDown={event => {
                  if (event.key === "Escape") {
                    event.stopPropagation()
                    event.preventDefault()
                    if (!busy) close()
                  }
                }}
              >
                <fieldset disabled={busy}>
                  {editing.remove
                    ? <p>Remove {name} sign-in for this workspace? The server token will still work.</p>
                    : password ? <PasswordSetup username={settings.username} /> : <GoogleSetup />}
                  <div className="access-actions">
                    <button type="button" onClick={close} autoFocus={editing.remove}>Cancel</button>
                    <button type="submit" className={editing.remove ? "danger" : undefined}>
                      {busy ? "Saving…" : editing.remove ? "Confirm removal" : password ? "Save password" : "Continue to Google"}
                    </button>
                  </div>
                </fieldset>
              </form>
            )}
          </div>
        )
      })}
      {error && <p role="alert">{error}</p>}
      {result && <p role="status">{result}</p>}
    </section>
  )
}
