import { useRef, useState } from "react"
import { z } from "zod"

const email = z.email()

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

export function googleConfiguration(data: FormData) {
  const value = (name: string) => String(data.get(name) ?? "").trim()
  const allowedEmails = [...new Set(value("allowedEmails").toLowerCase().split(/[,\s]+/).filter(Boolean))]
  if (!allowedEmails.length || allowedEmails.some(address => address.includes("*") || !email.safeParse(address).success)) {
    return { error: "List individual Google email addresses, separated by commas or line breaks." }
  }
  const clientId = value("clientId")
  const clientSecret = value("clientSecret")
  if (!clientId || !clientSecret) return { error: "Enter the Google client ID and client secret." }
  return { clientId, clientSecret, allowedEmails }
}

export function GoogleSetup() {
  return (
    <>
      <p>Verify an allowed Google account to activate these settings. Your server token will still work.</p>
      <RedirectUri />
      <label>
        Google client ID
        <input name="clientId" type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} required autoFocus />
      </label>
      <label>
        Google client secret
        <input name="clientSecret" type="password" autoComplete="off" required />
      </label>
      <label>
        Allowed email addresses
        <textarea
          name="allowedEmails" rows={2} placeholder="you@example.com" required autoComplete="off"
          aria-describedby="allowed-email-help" autoCapitalize="none" spellCheck={false}
        />
      </label>
      <small id="allowed-email-help">
        Include your own address. Enter each full email on a new line or separate them with commas.
      </small>
    </>
  )
}
