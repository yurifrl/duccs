import { Markdown } from "../marks"
import type { TextProps } from "./types"

/** A text part: the markdown a duck wrote, in the room's body tone. */
export function TextBlock({ text }: TextProps) {
  return <Markdown text={text} />
}
