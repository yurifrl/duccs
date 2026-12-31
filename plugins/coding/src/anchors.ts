import { type ChangeDesc, type Extension, MapMode, RangeSet, StateEffect } from "@codemirror/state"
import {
  Decoration, type DecorationSet, EditorView, gutter, GutterMarker, ViewPlugin, type ViewUpdate,
} from "@codemirror/view"
import {
  CommandError, REVIEW_NEIGHBOR_UNITS, type ReviewAnchor, ReviewAnchorSchema,
  type ReviewState, sha256Text,
} from "@duck/contracts"

export type AnchorFile = Pick<ReviewAnchor, "roomId" | "workspaceId" | "fileId" | "inputId" | "path" | "revision">
type Selection = Pick<ReviewAnchor, "from" | "to">

function boundary(text: string, offset: number): boolean {
  return !(offset > 0 && offset < text.length &&
    /[\uD800-\uDBFF]/.test(text[offset - 1]!) && /[\uDC00-\uDFFF]/.test(text[offset]!))
}

function valid(text: string, { from, to }: Selection): boolean {
  return Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= 0 && to > from &&
    to <= text.length && boundary(text, from) && boundary(text, to)
}

function sameFile(anchor: ReviewAnchor, file: AnchorFile) {
  return anchor.roomId === file.roomId && anchor.workspaceId === file.workspaceId && anchor.fileId === file.fileId
}

/** CodeMirror offsets count UTF-16 units in the normalized document, including tabs. */
export async function makeAnchor(file: AnchorFile, source: string, range: Selection): Promise<ReviewAnchor> {
  const text = source.replace(/\r\n?/g, "\n")
  if (!valid(text, range)) throw new CommandError("invalid", "Select a nonempty range of whole characters.")
  const { from, to } = range
  let left = Math.max(0, from - REVIEW_NEIGHBOR_UNITS)
  let right = Math.min(text.length, to + REVIEW_NEIGHBOR_UNITS)
  if (!boundary(text, left)) left++
  if (!boundary(text, right)) right--
  const [revision, selectionDigest, leftDigest, rightDigest] = await Promise.all([
    sha256Text(text), sha256Text(text.slice(from, to)), sha256Text(text.slice(left, from)), sha256Text(text.slice(to, right)),
  ])
  if (file.revision !== revision) throw new CommandError("stale", "This selection is from another revision.")
  const { roomId, workspaceId, fileId, inputId, path } = file
  return ReviewAnchorSchema.parse({
    roomId, workspaceId, fileId, inputId, path, revision, from, to, selectionLength: to - from,
    selectionDigest, leftLength: from - left, leftDigest, rightLength: right - to, rightDigest,
  })
}

async function matches(text: string, range: Selection, anchor: ReviewAnchor): Promise<boolean> {
  return valid(text, range) && await sha256Text(text.slice(range.from, range.to)) === anchor.selectionDigest
}

/** On another revision, verify all three fingerprints and reject a second match. */
async function locate(anchor: ReviewAnchor, text: string, revision: string, signal?: AbortSignal): Promise<Selection | undefined> {
  if (revision === anchor.revision) {
    return await matches(text, anchor, anchor) ? { from: anchor.from, to: anchor.to } : undefined
  }
  const { leftLength, rightLength, selectionLength } = anchor
  async function candidate(from: number): Promise<Selection | undefined> {
    const to = from + selectionLength
    if (!valid(text, { from, to }) || !boundary(text, from - leftLength) || !boundary(text, to + rightLength)) return
    // Check the bounded neighbors before hashing a possibly large selection.
    if (leftLength && await sha256Text(text.slice(from - leftLength, from)) !== anchor.leftDigest) return
    if (rightLength && await sha256Text(text.slice(to, to + rightLength)) !== anchor.rightDigest) return
    if (await matches(text, { from, to }, anchor)) return { from, to }
  }
  const last = text.length - rightLength - selectionLength
  const batch = 64
  let result: Selection | undefined
  for (let start = leftLength; start <= last; start += batch) {
    signal?.throwIfAborted()
    const hits = await Promise.all(Array.from({ length: Math.min(batch, last + 1 - start) }, (_, i) => candidate(start + i)))
    for (const hit of hits) {
      if (!hit) continue
      if (result) return
      result = hit
    }
  }
  return result
}

export async function recoverAnchor(anchor: ReviewAnchor, file: AnchorFile, source: string): Promise<Selection | undefined> {
  if (!sameFile(anchor, file)) return
  const text = source.replace(/\r\n?/g, "\n")
  const revision = await sha256Text(text)
  if (revision !== file.revision) return
  return locate(anchor, text, revision)
}

/** Insertions on either edge stay outside. Any change within the original target breaks the link. */
export function mapReviewRange(range: Selection, changes: ChangeDesc): Selection | undefined {
  let touched = false
  changes.iterChangedRanges((from, to) => {
    if (from < range.to && to > range.from) touched = true
  }, true)
  if (touched) return
  const from = changes.mapPos(range.from, 1, MapMode.TrackDel)
  const to = changes.mapPos(range.to, -1, MapMode.TrackDel)
  return from === null || to === null || from >= to ? undefined : { from, to }
}

class ReviewMarker extends GutterMarker {
  constructor(readonly rootId: string, readonly open: (id: string) => void) { super() }
  override toDOM(view: EditorView) {
    const button = view.dom.ownerDocument.createElement("button")
    button.type = "button"
    button.textContent = "●"
    button.dataset.reviewRoot = this.rootId
    button.setAttribute("aria-label", "Open code review")
    button.onclick = () => this.open(this.rootId)
    return button
  }
}

/** Dispatch this effect when the room's roots change without a document edit. */
export const refreshReviews = StateEffect.define<null>()
interface Tracked {
  root: ReviewState
  range?: Selection
}
const verified = StateEffect.define<Map<string, Tracked>>()

/** Install on the existing editor. Async verification never dispatches a document change. */
export function reviewDecorations(
  roots: () => readonly ReviewState[],
  file: () => AnchorFile | undefined,
  open: (rootId: string) => void,
  onStatus?: (rootId: string, outdated: boolean) => void,
): Extension {
  const plugin = ViewPlugin.fromClass(class {
    decorations: DecorationSet = Decoration.none
    markers: RangeSet<GutterMarker> = RangeSet.empty
    private tracked = new Map<string, Tracked>()
    private pending?: AbortController

    constructor(view: EditorView) { this.check(view) }

    update(update: ViewUpdate) {
      if (update.docChanged) {
        for (const entry of this.tracked.values()) {
          if (entry.range) entry.range = mapReviewRange(entry.range, update.changes)
        }
        this.draw(update.view)
      }
      const effects = update.transactions.flatMap((transaction) => transaction.effects)
      if (update.docChanged || effects.some((effect) => effect.is(refreshReviews))) this.check(update.view)
      for (const effect of effects) {
        if (!effect.is(verified)) continue
        this.tracked = effect.value
        this.draw(update.view)
      }
    }

    private draw(view: EditorView) {
      const marks = []
      const buttons = []
      for (const [rootId, { root, range }] of this.tracked) {
        if (!range) continue
        marks.push(Decoration.mark({
          class: root.resolved ? "cm-review-resolved" : "cm-review-open",
          attributes: { "data-review-root": rootId },
        }).range(range.from, range.to))
        buttons.push(new ReviewMarker(rootId, open).range(view.state.doc.lineAt(range.from).from))
      }
      this.decorations = Decoration.set(marks, true)
      this.markers = RangeSet.of(buttons, true)
    }

    private check(view: EditorView) {
      this.pending?.abort()
      this.pending = new AbortController()
      const { signal } = this.pending
      const current = file()
      const relevant = current ? roots().filter(({ anchor }) => sameFile(anchor, current)) : []
      const text = view.state.doc.toString()
      const apply = (next: Map<string, Tracked>) => {
        if (signal.aborted) return
        view.dispatch({ effects: verified.of(next) })
        for (const [id, entry] of next) onStatus?.(id, !entry.range)
      }
      void sha256Text(text).then(async (revision) => {
        if (signal.aborted) return
        const checks = relevant.map(async (root): Promise<[string, Tracked]> => {
          const previous = this.tracked.get(root.rootId)
          const { anchor } = root
          const unchanged = previous && JSON.stringify(previous.root.anchor) === JSON.stringify(anchor)
          // Once locally invalidated, only an undo to the original revision can revive the range.
          const range = unchanged && revision !== anchor.revision
            ? previous.range && await matches(text, previous.range, anchor) ? previous.range : undefined
            : await locate(anchor, text, revision, signal)
          return [root.rootId, { root, range }]
        })
        apply(new Map(await Promise.all(checks)))
      }).catch(() => apply(new Map(relevant.map((root) => [root.rootId, { root }]))))
    }

    destroy() { this.pending?.abort() }
  }, { decorations: (value) => value.decorations })

  return [
    plugin,
    gutter({ class: "cm-reviews", markers: (view) => view.plugin(plugin)?.markers ?? RangeSet.empty }),
    EditorView.baseTheme({
      ".cm-review-open": { backgroundColor: "rgba(227, 163, 42, 0.17)", borderBottom: "2px solid #bc861e" },
      ".cm-review-resolved": { borderBottom: "1px dotted currentColor" },
      ".cm-reviews button": { color: "#ad7914", cursor: "pointer", background: "none", border: "none" },
    }),
  ]
}
