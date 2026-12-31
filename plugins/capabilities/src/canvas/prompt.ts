import {
  type Registry,
  type Renderer,
} from "@duck/contracts"
import { CanvasConfigSchema } from "./config"

/**
 * The rules a duck holding `canvas` reads (§3, §5, §6), written once. What a source
 * and an edit look like is the renderer's own language, so that part is appended
 * from the renderer's `prompt()` rather than restated here.
 */
const RULES = `CANVAS
You can create named canvas pages in this chat.
- canvas_create creates a new page with a title and returns its surfaceId. Identical titles create separate pages.
- canvas_patch edits it in place. Prefer one patch to a rewritten body, and keep every id you do not mean to move exactly as it was.
- canvas_read returns the source you built and the element ids it declares. Read before you patch something you wrote in an earlier turn.
- Keep element ids stable across edits: an id is what a click and a comment stay attached to.
- A canvas consolidates: put the current answer on it, revise it as the work moves, and post a message only when the person must be told something.`

/**
 * The prompt section one grant of `canvas` gives a duck (§3): the rules, then the
 * language of the renderer the duck's config names, so the duck writes what its own
 * tab can draw. A renderer the host does not carry costs the section its language,
 * never its rules — the duck still knows what the tab is.
 */
export function canvasPrompt(config: unknown, renderers: Registry<Renderer>): string {
  const parsed = CanvasConfigSchema.safeParse(config)
  const renderer =
    parsed.success ? renderers.get(parsed.data.renderer) : undefined
  if (renderer === undefined) {
    return `${RULES}\n\nThis duck's canvas has no renderer registered yet, so no source can be drawn: tell the person the canvas is unavailable instead of writing one.`
  }
  return `${RULES}\n\nCANVAS LANGUAGE (${renderer.renderer})\n${renderer.prompt()}`
}
