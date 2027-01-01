import { EDITING_KEYS, type EditingAction } from "@duck/contracts/editing"

export interface Chord {
  key: string
  ctrlKey: boolean
  altKey: boolean
  metaKey: boolean
  shiftKey: boolean
}

/** The editing action a key press asks for, if it asks for one. */
export function editingAction(chord: Chord): EditingAction | undefined {
  if (chord.metaKey || chord.shiftKey || chord.ctrlKey === chord.altKey) return
  const modifier = chord.ctrlKey ? "ctrl" : "alt"
  const key = chord.key.toLowerCase()
  return EDITING_KEYS.find((entry) => entry.modifier === modifier && entry.key === key)?.action
}

/** What an action does to plain text: put the caret somewhere, or remove a range. */
export type Edit = { caret: number } | { remove: [from: number, to: number] }

const characters = new Intl.Segmenter()
const wordCharacter = /[\p{L}\p{M}\p{N}_]/u

const lineStart = (text: string, at: number) => at === 0 ? 0 : text.lastIndexOf("\n", at - 1) + 1
const lineEnd = (text: string, at: number) => {
  const found = text.indexOf("\n", at)
  return found < 0 ? text.length : found
}
const charBack = (text: string, at: number) => characters.segment(text).containing(at - 1)?.index ?? 0
const charForward = (text: string, at: number) => {
  const found = characters.segment(text).containing(at)
  return found ? found.index + found.segment.length : text.length
}
function wordBack(text: string, at: number) {
  while (at > 0 && !wordCharacter.test(text.charAt(at - 1))) at--
  while (at > 0 && wordCharacter.test(text.charAt(at - 1))) at--
  return at
}
function wordForward(text: string, at: number) {
  while (at < text.length && !wordCharacter.test(text.charAt(at))) at++
  while (at < text.length && wordCharacter.test(text.charAt(at))) at++
  return at
}

/** `start` to `end` is the selection; `caret` is whichever of the two is the moving end. */
export function editText(action: EditingAction, text: string, start: number, end: number, caret = end): Edit {
  const selected = start !== end
  switch (action) {
    case "line-start": return { caret: lineStart(text, caret) }
    case "line-end": return { caret: lineEnd(text, caret) }
    case "char-back": return { caret: selected ? start : charBack(text, caret) }
    case "char-forward": return { caret: selected ? end : charForward(text, caret) }
    case "word-back": return { caret: wordBack(text, caret) }
    case "word-forward": return { caret: wordForward(text, caret) }
    case "delete-char-forward": return { remove: selected ? [start, end] : [start, charForward(text, start)] }
    // At the edge of a line these join it with the neighbouring one, as the shell and editor do.
    case "delete-to-line-start": {
      if (selected) return { remove: [start, end] }
      const from = lineStart(text, start)
      return { remove: [from === start ? charBack(text, start) : from, start] }
    }
    case "delete-to-line-end": {
      if (selected) return { remove: [start, end] }
      const to = lineEnd(text, start)
      return { remove: [start, to === start ? charForward(text, start) : to] }
    }
  }
}
