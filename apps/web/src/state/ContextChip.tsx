import type { ComposerContext } from "@duck/contracts"
import { useEffect, useState } from "react"

/** Show expiry even if the user has not tried to send the draft yet. */
export function ContextChip({ context, remove, retry, sendWithout }: {
  context: ComposerContext
  remove(): void
  retry?: () => void
  sendWithout?: () => void
}) {
  const { claimBy, signal, label, detail } = context
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    const expire = () => setExpired(true)
    setExpired(!!signal?.aborted || (claimBy !== undefined && Date.now() >= claimBy))
    signal?.addEventListener("abort", expire, { once: true })
    const timer = claimBy === undefined ? undefined : setTimeout(expire, Math.max(0, claimBy - Date.now()))
    return () => {
      clearTimeout(timer)
      signal?.removeEventListener("abort", expire)
    }
  }, [claimBy, signal])

  return (
    <div className="message-context">
      <strong>{label}</strong>
      {expired ? <>
        <span role="status">Context expired</span>
        {retry && <button type="button" onClick={retry}>Retry with selection</button>}
        {sendWithout && <button type="button" onClick={sendWithout}>Send without context</button>}
      </> : detail && <span>{detail}</span>}
      <button type="button" aria-label={`Remove shared context ${label}`} onClick={remove}>×</button>
    </div>
  )
}
