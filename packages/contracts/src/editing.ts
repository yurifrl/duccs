/**
 * The line-editing keys every text box answers to, as in a shell (readline). This is the one list:
 * each surface maps the actions onto its own editing commands, so an action added here has to be
 * handled by all of them before the code compiles.
 */
export const EDITING_KEYS = [
  { modifier: "ctrl", key: "a", action: "line-start" },
  { modifier: "ctrl", key: "e", action: "line-end" },
  { modifier: "ctrl", key: "b", action: "char-back" },
  { modifier: "ctrl", key: "f", action: "char-forward" },
  { modifier: "alt", key: "b", action: "word-back" },
  { modifier: "alt", key: "f", action: "word-forward" },
  { modifier: "ctrl", key: "u", action: "delete-to-line-start" },
  { modifier: "ctrl", key: "k", action: "delete-to-line-end" },
  { modifier: "ctrl", key: "d", action: "delete-char-forward" },
] as const

export type EditingAction = typeof EDITING_KEYS[number]["action"]
