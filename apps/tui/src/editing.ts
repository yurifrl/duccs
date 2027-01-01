import { EDITING_KEYS, type EditingAction } from "@duck/contracts/editing"
import type { TextareaAction, TextareaOptions } from "@opentui/core"

const actions: Record<EditingAction, TextareaAction> = {
  "line-start": "line-home",
  "line-end": "line-end",
  "char-back": "move-left",
  "char-forward": "move-right",
  "word-back": "word-backward",
  "word-forward": "word-forward",
  "delete-to-line-start": "delete-to-line-start",
  "delete-to-line-end": "delete-to-line-end",
  "delete-char-forward": "delete",
}

/** Every terminal text box takes these. A terminal reports Alt as meta. */
export const editingKeyBindings: NonNullable<TextareaOptions["keyBindings"]> = EDITING_KEYS.map(
  ({ modifier, key, action }) => ({ name: key, ctrl: modifier === "ctrl", meta: modifier === "alt", action: actions[action] }),
)
