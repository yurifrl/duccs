import { editingAction, editText } from "@duck/client/editing"

type TextField = HTMLInputElement | HTMLTextAreaElement

/** A field that exposes a caret. Number and email inputs do not, so the browser keeps their keys. */
const isTextField = (target: EventTarget | null): target is TextField =>
  (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && target.selectionStart !== null

/** Whether a key press edits the text under it. App shortcuts give way to these. */
export function editsText(event: KeyboardEvent): boolean {
  const { target } = event
  if (!editingAction(event)) return false
  return isTextField(target) ||
    target instanceof Element && !!target.closest("[contenteditable]:not([contenteditable=false])")
}

function apply(event: KeyboardEvent) {
  const field = event.target
  if (event.defaultPrevented || event.isComposing || event.getModifierState("AltGraph") || !isTextField(field)) return
  const action = editingAction(event)
  if (!action) return
  event.preventDefault()
  const start = field.selectionStart ?? 0
  const end = field.selectionEnd ?? start
  const edit = editText(action, field.value, start, end, field.selectionDirection === "backward" ? start : end)
  if ("caret" in edit) return field.setSelectionRange(edit.caret, edit.caret)
  const [from, to] = edit.remove
  if (from === to || field.readOnly) return
  field.setSelectionRange(from, to)
  // The browser's own delete command keeps undo working and reports the change as typing does.
  field.ownerDocument.execCommand("delete")
}

/**
 * Gives every input and textarea in a document the editing keys, including those of plugin views.
 * It listens during capture, so a view that stops key events from bubbling cannot lose them.
 * Code editors are not form fields and bind the same list through their own keymap.
 */
export function lineEditing(page: Document): () => void {
  page.addEventListener("keydown", apply, true)
  return () => page.removeEventListener("keydown", apply, true)
}
