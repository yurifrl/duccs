import { palette } from "../theme"
import type { TreeRowKind } from "./watch-tree"

/** The side of the square every glyph is drawn in, so the names beside them line up (§6). */
export const GLYPH_SIZE = 16

const FOLDER =
  "M1.75 4.25c0-.55.45-1 1-1h3.1c.27 0 .52.1.7.3l1.2 1.2h5.5c.55 0 1 .45 1 1v6c0 .55-.45 1-1 1h-10.5c-.55 0-1-.45-1-1z"
const SHEET = "M4 1.75h5.25L12.75 5.25v8c0 .55-.45 1-1 1H4c-.55 0-1-.45-1-1v-10.5c0-.55.45-1 1-1z"
const FOLD = "M9.25 1.75v3.5h3.5"
/** The three strokes of an asterisk, centred in the sheet's body. */
const STAR = "M8 7.25v4.5M6.05 8.4l3.9 2.2M9.95 8.4l-3.9 2.2"

/**
 * The mark in front of a row (§6). What is watched is drawn in the accent, a watched folder
 * filled; what is only on the way to an entry, or inside one, is a faint outline. So the tree says
 * what the channel watches before a name is read.
 */
export function FileGlyph({ kind }: { kind: Exclude<TreeRowKind, "more"> }) {
  const watched = kind === "file" || kind === "folder" || kind === "glob"
  const stroke = watched ? palette.accent : palette.faint
  const folder = kind === "folder" || kind === "path"
  return (
    <svg
      width={GLYPH_SIZE}
      height={GLYPH_SIZE}
      viewBox="0 0 16 16"
      fill="none"
      stroke={stroke}
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ flexShrink: 0, display: "block" }}
    >
      {folder ? (
        <path d={FOLDER} fill={kind === "folder" ? palette.accent : "none"} />
      ) : (
        <>
          <path d={SHEET} />
          <path d={kind === "glob" ? STAR : FOLD} />
        </>
      )}
    </svg>
  )
}
