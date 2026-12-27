import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from "react"
import { z } from "zod"

type Setup = { token: string; clientId: string; clientSecret: string; allowedEmails: string[] }
const email = z.email()
const setupFailure = "Couldn’t save the configuration. Check your connection and try again."
const errors: Record<number, string> = {
  400: "Check the Google client ID, client secret and allowed email addresses.",
  403: "The setup code was rejected. Check the deployment’s DUCC_TOKEN and try again.",
  409: "Google sign-in is already configured. Reload this page to sign in.",
  503: "The server couldn’t save the configuration. Try again shortly.",
}

function RedirectUri() {
  const uri = `${window.location.origin}/auth/callback`
  const address = useRef<HTMLOutputElement>(null)
  const [help, setHelp] = useState("Add this URI to your Google OAuth web client.")

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(uri)
      setHelp("URI copied. Paste it into your Google OAuth web client.")
    } catch {
      const selection = window.getSelection()
      if (address.current && selection) {
        address.current.focus()
        selection.selectAllChildren(address.current)
        setHelp("URI selected. Copy it manually into your Google OAuth web client.")
      } else {
        setHelp("Select the URI and copy it manually into your Google OAuth web client.")
      }
    }
  }

  return (
    <div className="oauth-redirect">
      <div>
        <label htmlFor="oauth-callback">Authorized redirect URI</label>
        <button type="button" onClick={copy}>Copy URI</button>
      </div>
      <output id="oauth-callback" ref={address} tabIndex={0} aria-live="off">{uri}</output>
      <small role="status" aria-live="polite">{help}</small>
    </div>
  )
}

/** Credentials live in the form only until the setup request. Never render a server error body. */
export function GoogleSetup({ code, failed, submit }: {
  code: RefObject<string>
  failed: boolean
  submit: (values: Setup, signal: AbortSignal) => Promise<Response>
}) {
  const tokenInput = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(failed
    ? "Google sign-in failed. Check the redirect URI, credentials and allowed accounts, then try again."
    : "")

  useLayoutEffect(() => {
    if (!code.current || !tokenInput.current) return
    tokenInput.current.value = code.current
    code.current = ""
  }, [code])
  useEffect(() => () => pending.current?.abort(), [])

  const configure = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending.current) return
    const form = event.currentTarget
    const data = new FormData(form)
    const value = (name: string) => String(data.get(name) ?? "").trim()
    const allowedEmails = [...new Set(value("allowedEmails").toLowerCase().split(/[,\s]+/).filter(Boolean))]
    if (!allowedEmails.length || allowedEmails.some(address => address.includes("*") || !email.safeParse(address).success)) {
      setError("List individual Google email addresses, separated by commas or line breaks.")
      return
    }
    const token = value("token")
    const clientId = value("clientId")
    const clientSecret = value("clientSecret")
    if (!token || !clientId || !clientSecret) {
      setError("Enter the setup code, Google client ID and client secret.")
      return
    }
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError("")
    try {
      const result = await submit({ token, clientId, clientSecret, allowedEmails }, controller.signal)
      if (result.status !== 200) {
        setError(errors[result.status] ?? setupFailure)
        return
      }
      const body: unknown = await result.json()
      if (!body || typeof body !== "object" || !("ok" in body) || body.ok !== true) {
        setError(setupFailure)
        return
      }
      if (controller.signal.aborted) return
      form.reset()
      window.location.replace("/auth/login")
    } catch {
      if (!controller.signal.aborted) setError(setupFailure)
    } finally {
      pending.current = undefined
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return (
    <>
      <h1 id="access-heading">Set up Google sign-in</h1>
      <p>This workspace stays private until you sign in with an allowed Google account.</p>
      <RedirectUri />
      <form onSubmit={configure} autoComplete="off" method="post" action="/auth/setup">
        <fieldset disabled={busy}>
          <label>
            Setup code
            <input ref={tokenInput} name="token" type="password" autoComplete="off" placeholder="Deployment DUCC_TOKEN" required />
          </label>
          <label>
            Google client ID
            <input name="clientId" type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} required />
          </label>
          <label>
            Google client secret
            <input name="clientSecret" type="password" autoComplete="off" required />
          </label>
          <label>
            Allowed email addresses
            <textarea
              name="allowedEmails" rows={2} placeholder="you@example.com" required
              aria-describedby="allowed-email-help" autoCapitalize="none" spellCheck={false}
            />
          </label>
          <small id="allowed-email-help">Include your own address. Enter each full email on a new line or separate them with commas.</small>
          {error && <p role="alert">{error}</p>}
          <button type="submit">{busy ? "Saving…" : "Continue to Google"}</button>
        </fieldset>
      </form>
    </>
  )
}
