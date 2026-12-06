import type { ReactNode } from "react"
import { Text } from "tamagui"

import { marks, palette } from "./theme"

const MARK = /(@[A-Za-z0-9_-]+|`[^`]+`)/g

/**
 * The inline marks of §6: text stays text; a mention and a code span are the
 * only shapes it takes. Nothing is ever parsed as HTML.
 */
export function markedText(text: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(MARK)) {
    const at = match.index ?? 0
    if (at > last) out.push(text.slice(last, at))
    const token = match[0]
    if (token.startsWith("`")) {
      out.push(
        <Text key={at} {...marks.code}>
          {token.slice(1, -1)}
        </Text>,
      )
    } else {
      out.push(
        <Text key={at} {...marks.mention}>
          {token}
        </Text>,
      )
    }
    last = at + token.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** A paragraph with its marks; the mark styles come from the one configuration. */
export function Marks({ text }: { text: string }) {
  return (
    <Text fontFamily="sans" fontSize={13} lineHeight="21px" color={palette.slate}>
      {markedText(text)}
    </Text>
  )
}
