import { useLayoutEffect, useRef, type ReactNode } from "react"

/**
 * A panel that slides over the page from the left, for what has no column of its own on a narrow
 * screen. It is a modal dialog, so the page behind it takes no input while it is open; Escape and a
 * press outside it ask to close it.
 */
export function Drawer({ open, label, onClose, children }: {
  open: boolean
  label: string
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // Closed before React removes the node, so the browser can give focus back to what opened it.
  useLayoutEffect(() => {
    if (!open) return
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-label={label}
      onCancel={(event) => {
        // A dialog opened from inside reports its own Escape here too; that closes only itself.
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        onClose()
      }}
      // The dialog has no padding, so a press that lands on it and on no child is on the backdrop.
      onClick={(event) => { if (event.target === event.currentTarget) onClose() }}
    >
      {children}
    </dialog>
  )
}
