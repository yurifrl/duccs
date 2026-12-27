import type { CompletionContext } from "@codemirror/autocomplete"
import { type Diagnostic, setDiagnostics } from "@codemirror/lint"
import { EditorState, type Extension, StateEffect, StateField } from "@codemirror/state"
import { Decoration, EditorView, GutterMarker, gutter, hoverTooltip, ViewPlugin } from "@codemirror/view"

import { refreshReviews, reviewDecorations } from "./anchors"
import { framesOf } from "./debug"
import { offsets } from "./diagnostics"
import type { CodingSession } from "./session"

class Dot extends GutterMarker {
  toDOM() {
    const button = document.createElement("button")
    button.type = "button"
    button.setAttribute("aria-label", "Remove breakpoint")
    button.textContent = "●"
    return button
  }
}
const dot = new Dot()
const refresh = StateEffect.define<null>()

/** Extensions for the mounted Files editor only. No document replacements or parallel editor state. */
export function codingExtensions(session: CodingSession): readonly Extension[] {
  const { view: host } = session
  const reviews = () => session.project?.pins ? host.reviews : []
  function breakpoint() {
    const point = session.project?.runs.breakpoint
    return point && "path" in point && point.path === session.currentFile()?.path ? point.line : undefined
  }

  function lines(state: EditorState) {
    const { paused } = session.project?.runs ?? {}
    if (!paused || !session.outputCurrent) return Decoration.none
    const frame = framesOf(paused.launch, paused.state).find((frame) => frame.id === paused.frameId)
    const file = session.currentFile()
    const compiled = paused.launch.build.input.files.find((item) => item.path === file?.path)
    if (!file || frame?.path !== file.path || !compiled || compiled.content !== state.doc.toString() ||
      frame.line < 1 || frame.line > state.doc.lines) return Decoration.none
    return Decoration.set([Decoration.line({ class: "cm-paused" }).range(state.doc.line(frame.line).from)])
  }

  const stoppedLine = StateField.define({
    create: lines,
    update(value, tr) {
      return tr.docChanged || tr.effects.some((effect) => effect.is(refresh)) ? lines(tr.state) : value
    },
    provide: (field) => EditorView.decorations.from(field),
  })

  const sync = ViewPlugin.fromClass(class {
    private unsubscribe: () => void
    private pending = false
    private disposed = false
    private last?: CodingSession["live"]
    private roots = ""
    private markers = ""
    constructor(view: EditorView) {
      const update = () => {
        if (this.pending) return
        this.pending = true
        queueMicrotask(() => {
          this.pending = false
          if (this.disposed || host.signal.aborted) return
          const file = session.currentFile()
          const live = session.live
          const runs = session.project?.runs
          const marks = JSON.stringify([file?.fileId, breakpoint(), session.outputCurrent, runs?.paused?.state.id, runs?.paused?.frameId])
          const roots = JSON.stringify([file?.fileId, reviews().map((root) => root.messageId)])
          const moved = marks !== this.markers
          if (this.last !== live || moved) {
            const problems: Diagnostic[] = []
            const source = live?.input.files.find((item) => item.path === file?.path)
            if (live && file && source && source.content === view.state.doc.toString()) {
              for (const item of live.issues) {
                if (item.location?.path !== file.path) continue
                problems.push({ ...offsets(source.content, item.location), message: item.message,
                  severity: item.severity === "note" ? "info" : item.severity })
              }
            }
            view.dispatch(setDiagnostics(view.state, problems))
          }
          const effects = []
          if (moved) effects.push(refresh.of(null))
          if (this.roots !== roots) effects.push(refreshReviews.of(null))
          this.markers = marks
          this.roots = roots
          this.last = live
          if (effects.length) view.dispatch({ effects })
          if (moved && runs?.paused) {
            // Follow only a validated stop, preserving the user's selection and focus.
            const stop = view.state.field(stoppedLine).iter()
            if (stop.value) view.dispatch({ effects: EditorView.scrollIntoView(stop.from, { yMargin: 36 }) })
          }
        })
      }
      this.unsubscribe = session.subscribe(update)
      update()
    }
    destroy() {
      this.disposed = true
      this.unsubscribe()
    }
  })

  async function complete(ctx: CompletionContext) {
    const token = ctx.matchBefore(/[\w$]*$/)
    if (!session.languageService || !session.currentFile()) return null
    if (!token || (!ctx.explicit && !token.text && !ctx.matchBefore(/(?:\.|->|::)$/))) return null
    const control = new AbortController()
    ctx.addEventListener("abort", () => control.abort(), { onDocChange: true })
    try {
      const options = await session.symbol("completion", ctx.pos, control.signal)
      return Array.isArray(options) && !ctx.aborted ? { from: token.from, options } : null
    } catch (error) {
      if (ctx.explicit && !control.signal.aborted) session.report(error)
      return null
    }
  }

  return [
    sync, stoppedLine,
    reviewDecorations(reviews, () => session.currentFile(), host.openThread, host.reviewStatus),
    gutter({
      class: "cm-breakpoint", renderEmptyElements: true,
      lineMarker: (view, line) => view.state.doc.lineAt(line.from).number === breakpoint() ? dot : null,
      lineMarkerChange: (update) => update.transactions.some((item) => item.effects.some((effect) => effect.is(refresh))),
      domEventHandlers: {
        mousedown(view, line) {
          if (!session.currentFile()) return false
          session.breakpoint(view.state.doc.lineAt(line.from).number)
          return true
        },
      },
    }),
    EditorView.baseTheme({
      ".cm-breakpoint .cm-gutterElement": { width: "14px", cursor: "pointer", color: "#e76b76" },
      ".cm-breakpoint button": { padding: 0, color: "inherit", border: "none", background: "none" },
      ".cm-line.cm-paused": { backgroundColor: "rgba(220, 163, 55, 0.22)", boxShadow: "inset 2px 0 #e5b655" },
    }),
    EditorState.languageData.of(() => [{ autocomplete: complete }]),
    hoverTooltip(async (view, pos) => {
      if (!session.languageService || !session.currentFile()) return null
      const word = view.state.wordAt(pos)
      if (!word) return null
      const value = await session.symbol("hover", pos).catch(() => undefined)
      if (typeof value !== "string") return null
      return { pos: word.from, end: word.to, above: true, create() {
        const dom = document.createElement("pre")
        dom.className = "coding-tip"
        dom.textContent = value
        return { dom }
      } }
    }),
  ]
}
