import {
  CODING_VERSION, type CodingAction, type CodingEvidence, type CodingDiagnostic, type CodingConsent,
  type EditorSelection, type ReviewCommand, type ReviewState,
  type WorkspaceController, type WorkspaceView, codingActions, CommandError, RoomSchema,
} from "@duck/contracts"

import { type AnchorFile, makeAnchor, recoverAnchor } from "./anchors"
import { browserJobs, call } from "./browser/jobs"
import { captureProject, type CapturedProject, type ProjectSelection, selectProject } from "./browser/project"
import { Runs, type Job } from "./builds"
import { buildDiagnostics, completions, description, diagnosticId, diagnostics, locations, type Location, offsets, position } from "./diagnostics"
import { absolutePath, languageOf, profiles, type ProjectDraft, projectSettings, relativePath } from "./profiles"
import type { BuildResult } from "./queries"
import { availableEvidence, type Extra, type Preview, selectedEvidence, selectionLabel } from "./preview"
import { sharing } from "./sharing"

import { type PanelName, panelOwners } from "./panels"

interface Project {
  selection: ProjectSelection
  attachmentId: string
  signal: AbortSignal
  jobs: ReturnType<typeof browserJobs>
  pins?: ReturnType<typeof sharing>
  runs: Runs
}

function stale() { return new CommandError("stale", "The source changed. Select the latest text.") }

function fileIn(input: CapturedProject, workspaceId: string, roomId: string, path: string): AnchorFile {
  const source = input.sources.find((item) => item.path === path)
  if (!source) throw new Error("Choose this file in the project first.")
  const { fileId, revision } = source
  return { fileId, revision, roomId, workspaceId, path, inputId: input.id }
}

type Kind = CodingConsent["kind"]
type SymbolAction = "hover" | "definition" | "references" | "completion"

export class CodingSession implements WorkspaceController {
  private listeners = new Set<() => void>()
  private version = 0
  private lifetime?: AbortController
  private listing?: AbortController
  private generation = 0
  private debounce?: ReturnType<typeof setTimeout>
  private analysis?: AbortController
  private bufferKey = ""
  private preparing?: symbol
  private nextPreview?: { intent: Preview["intent"]; selection: EditorSelection; root?: ReviewState }
  project?: Project
  referenceOpen = false
  draft?: ProjectDraft
  preview?: Preview
  pending?: string
  error?: string
  live?: { input: CapturedProject; issues: CodingDiagnostic[] }
  result?: { input: CapturedProject; title: string; detail?: string; locations?: Location[] }
  readonly opted = new Map<Kind, Set<string>>()
  private readonly preferences = new Map<string, { duckId: string }>()
  private readonly overflow = new Map<Kind, number>()

  get suppressed() {
    return [...this.overflow.values()].reduce((total, count) => total + count, 0)
  }

  get checking() {
    return this.debounce !== undefined || this.analysis !== undefined
  }

  get languageService() {
    return this.project && profiles[this.project.selection.language].languageService
  }

  get outputCurrent() {
    const output = this.project?.runs.output
    return !!output && output.input.id === this.live?.input.id
  }

  constructor(readonly view: WorkspaceView) {
    const stop = view.editor.subscribe(() => this.edited())
    const unsubscribe = view.subscribe("patch", ({ changes }) => {
      if (!this.project?.pins) return
      for (const { kind, id, body } of changes) {
        if (kind === "duck-spec") this.revoke((duckId) => duckId === id)
        if (kind === "room" && id === view.room.id) {
          const room = RoomSchema.safeParse(body).data
          this.revoke((duckId) => !room?.duckIds.includes(duckId))
        }
      }
    })
    view.signal.addEventListener("abort", () => {
      stop()
      unsubscribe()
      this.listing?.abort()
      this.detach()
      this.listeners.clear()
    }, { once: true })
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  snapshot = () => this.version
  changed = () => {
    this.version++
    for (const listener of this.listeners) listener()
  }

  toggleReference() {
    this.referenceOpen = !this.referenceOpen
    this.changed()
  }

  open(panel: PanelName) {
    this.view.activate(panelOwners[panel].owner, panel)
  }

  report(error: unknown) {
    if (this.view.signal.aborted) return
    this.error = error instanceof Error ? error.message : "This action is unavailable."
    this.changed()
  }

  selectProject = (workspaceId: string) => {
    this.listing?.abort()
    this.preparing = undefined
    const listing = new AbortController()
    this.listing = listing
    this.open("problems")
    this.pending = "Listing project files…"
    this.error = undefined
    this.draft = this.preview = undefined
    this.changed()
    void selectProject(this.view.editor, workspaceId, listing.signal).then((candidates) => {
      if (listing.signal.aborted) return
      const item = this.view.editor.workspace(workspaceId)
      if (!item) throw stale()
      const selected = this.view.editor.selection()
      const current = selected && relativePath(item, selected.path)
      const entry = current && languageOf(current) ? current :
        candidates.find((path) => /(^|\/)main\.(cpp|c|rs|zig)$/.test(path)) ?? candidates.find(languageOf)
      if (!entry) throw new Error("No supported entry file here. Choose a C, C++, Rust or Zig project.")
      const currentProject = this.project?.selection
      const paths = currentProject?.workspaceId === workspaceId
        ? [...new Set([entry, ...currentProject.paths.filter((path) => candidates.includes(path))])] : [entry]
      if (current && !paths.includes(current) && candidates.includes(current)) paths.push(current)
      this.draft = { workspaceId, entry, candidates, paths }
    }).catch((error) => { if (!listing.signal.aborted) this.report(error) }).finally(() => {
      if (!listing.signal.aborted) {
        this.pending = undefined
        this.changed()
      }
    })
  }

  cancelPicker() {
    this.preparing = undefined
    this.listing?.abort()
    this.nextPreview = undefined
    this.draft = undefined
    this.preview = undefined
    this.pending = undefined
    this.error = undefined
    this.changed()
  }

  async attach(draft: ProjectDraft) {
    if (this.project?.runs.paused) {
      this.report(new Error("Stop the current debugger before changing projects."))
      return
    }
    const { editor } = this.view
    this.listing?.abort()
    const request = new AbortController()
    this.listing = request
    this.pending = "Verifying selected files…"
    this.error = undefined
    this.changed()
    try {
      const { selection, target } = await projectSettings(draft, request.signal)
      const input = await captureProject(editor, selection, request.signal)
      request.signal.throwIfAborted()
      this.detach()
      const lifetime = new AbortController()
      this.lifetime = lifetime
      const signal = AbortSignal.any([this.view.signal, lifetime.signal])
      const unsupported: CodingAction[] = profiles[selection.language].languageService ? [] : ["hover", "definition", "references"]
      const { attachmentId, actions } = await call(this.view, "coding.connect", {
        roomId: this.view.room.id, workspaceId: selection.workspaceId, version: CODING_VERSION, target,
        actions: codingActions.filter((action) => !unsupported.includes(action)),
      })
      // Complete the handshake even if the picker closed, so the new host lease can be returned.
      if (request.signal.aborted || signal.aborted || !editor.workspace(selection.workspaceId)) {
        lifetime.abort()
        await call(this.view, "coding.detach", { attachmentId }).catch(() => {})
        return
      }
      const jobs = browserJobs(this.view, attachmentId, signal)
      const pins = actions.includes("context") ? sharing(this.view, attachmentId, jobs, signal) : undefined
      // Runs admits one build at a time. Its output remains inspectable after an edit, but may
      // only update live diagnostics or wake a duck for the generation which started that build.
      let capturedAt = -1
      const runs = new Runs(jobs, (cancel) => {
        capturedAt = this.generation
        return captureProject(editor, selection, AbortSignal.any([cancel, signal]))
      }, this.changed, (input, issues) => this.acceptDiagnostics(input, issues, capturedAt),
      (input, result) => {
        if (this.generation === capturedAt && !signal.aborted) this.runEvent(input, result)
      })
      this.project = { selection, attachmentId, signal, jobs, pins, runs }
      this.bufferKey = this.buffers()
      this.draft = undefined
      const folder = editor.workspace(selection.workspaceId)!
      const preview = this.nextPreview
      this.nextPreview = undefined
      if (pins && preview) await this.prepare(preview.intent, preview.selection, preview.root)
      else {
        const focused = editor.selection()
        if (!focused || !selection.paths.includes(relativePath(folder, focused.path) ?? "")) {
          await editor.open(absolutePath(folder, selection.entry))
        }
      }
      if (signal.aborted) return
      // Opening the entry or editing a dependency during connection can invalidate the verified input.
      const unchanged = input.sources.every(({ path, fileId, bufferVersion }) => {
        const current = editor.buffer(absolutePath(folder, path))
        return current?.revision === bufferVersion && (!current || (fileId === current.fileId && !current.conflict))
      })
      void this.analyze(unchanged ? input : undefined)
    } catch (error) {
      if (!request.signal.aborted) this.report(error)
    } finally {
      if (this.listing === request) {
        this.pending = undefined
        this.changed()
      }
    }
  }

  detach() {
    const current = this.project
    clearTimeout(this.debounce)
    this.debounce = undefined
    this.analysis?.abort()
    this.analysis = undefined
    this.lifetime?.abort()
    this.project = undefined
    this.referenceOpen = false
    this.opted.clear()
    this.preferences.clear()
    this.preparing = undefined
    this.result = this.live = this.preview = undefined
    this.overflow.clear()
    this.generation++
    if (current) {
      void current.runs.close().catch(() => {})
      void current.jobs.dispose().catch(() => {})
      void call(this.view, "coding.detach", { attachmentId: current.attachmentId }).catch(() => {})
    }
    this.changed()
  }

  private buffers() {
    const selection = this.project?.selection
    if (!selection) return ""
    const editor = this.view.editor
    const folder = editor.workspace(selection.workspaceId)
    if (!folder) return ""
    return JSON.stringify(selection.paths.map((item) => {
      const buffer = editor.buffer(absolutePath(folder, item))
      return buffer && [buffer.fileId, buffer.revision, buffer.conflict]
    }))
  }

  private edited() {
    const key = this.buffers()
    if (this.project && !key) {
      this.detach()
      return
    }
    if (this.project && this.bufferKey !== key) {
      this.bufferKey = key
      this.generation++
      this.analysis?.abort()
      clearTimeout(this.debounce)
      this.live = this.result = undefined
      this.debounce = setTimeout(() => { void this.analyze() }, 300)
    }
    this.changed()
  }

  private async capture(signal?: AbortSignal) {
    const project = this.project
    if (!project) throw new Error("Choose a project first.")
    return captureProject(this.view.editor, project.selection,
      signal ? AbortSignal.any([signal, project.signal]) : project.signal)
  }

  async analyze(captured?: CapturedProject) {
    const project = this.project
    if (!project) return
    this.analysis?.abort()
    clearTimeout(this.debounce)
    this.debounce = undefined
    const controller = new AbortController()
    this.analysis = controller
    this.changed()
    const signal = AbortSignal.any([controller.signal, project.signal])
    const generation = ++this.generation
    try {
      const input = captured ?? await this.capture(signal)
      const issues = input.language === "cpp" || input.language === "c"
        ? diagnostics(input, await project.jobs.language(input, "diagnostics", { line: 0, character: 0 }, signal))
        : buildDiagnostics(input, await project.jobs.check(input, signal))
      signal.throwIfAborted()
      this.acceptDiagnostics(input, issues, generation)
    } catch (error) {
      if (!signal.aborted) this.report(error)
    } finally {
      if (this.analysis === controller) {
        this.analysis = undefined
        this.changed()
      }
    }
  }

  private acceptDiagnostics(input: CapturedProject, issues: CodingDiagnostic[], generation: number) {
    const project = this.project
    if (!project || this.generation !== generation) return
    this.live = { input, issues }
    this.changed()
    if (this.opted.get("diagnostic")?.size) {
      void this.failureEvent("diagnostic", input, issues, generation).catch((error) => this.report(error))
    }
  }

  private runEvent(input: CapturedProject, result: BuildResult) {
    const run = result.run
    if (!run || !this.opted.get("trap")?.size) return
    const frame = run.trap?.find((item) => item.path)
    const issues: CodingDiagnostic[] = []
    if (frame?.path) {
      const start = { line: Math.max(0, frame.line - 1), character: 0 }
      issues.push({ message: run.stderr || "Exception", severity: "error",
        location: { path: frame.path, start, end: { ...start, character: 1 } } })
    } else if (run.exitCode !== 0) return
    void this.failureEvent("trap", input, issues, this.generation, result).catch((error) => this.report(error))
  }

  private async failureEvent(
    kind: Kind, input: CapturedProject, issues: CodingDiagnostic[], generation: number, build?: BuildResult,
  ) {
    const project = this.project
    if (!project?.pins) return
    const base = { attachmentId: project.attachmentId, inputId: input.id, kind, generation,
      eventId: crypto.randomUUID(), runId: build?.run?.id }
    const first = issues.find((issue) => issue.severity === "error")
    if (!first) {
      const reply = await project.pins.notify({ ...base, cause: "recovered", diagnosticId: "clear" })
      if (reply.accepted && project === this.project && this.generation === generation && this.overflow.delete(kind)) {
        this.changed()
      }
      return
    }
    const path = first.location?.path
    const source = input.sources.find((item) => item.path === path)
    const file = input.files.find((item) => item.path === path)
    if (!source || !file || !first.location) return
    const range = offsets(file.content, first.location)
    if (range.from === range.to) return
    const expected: CodingEvidence = {
      inputId: input.id, path: source.path, fileId: source.fileId, revision: source.revision, range,
      buildId: build?.buildId, runId: base.runId,
    }
    const related = [first, ...issues.filter((item) => item.severity === "note" && item.location?.path === path)]
    const diagnosticIdValue = await diagnosticId(first, file.content)
    if (project.signal.aborted || this.generation !== generation) return
    const reply = await project.pins.notify({ ...base, diagnosticId: diagnosticIdValue, evidence: expected,
      cause: kind === "trap" ? "run" : "edit" }, { expected, project: input, diagnostics: related, build })
    if (reply.suppressed && project === this.project && this.generation === generation) {
      this.overflow.set(kind, (this.overflow.get(kind) ?? 0) + reply.suppressed)
      this.changed()
    }
  }

  /** Mirror host revocation, including a pending grant check in this window. */
  private revoke(matches: (duckId: string) => boolean) {
    for (const [key, attempt] of this.preferences) if (matches(attempt.duckId)) this.preferences.delete(key)
    let removed = false
    for (const ids of this.opted.values()) for (const id of ids) {
      if (matches(id)) {
        ids.delete(id)
        removed = true
      }
    }
    if (removed) this.changed()
  }

  async consent(duckId: string, kind: Kind, enabled: boolean) {
    const project = this.project
    if (!project?.pins) return
    const key = JSON.stringify([kind, duckId])
    const request = { duckId }
    this.preferences.set(key, request)
    const current = () => project === this.project && this.preferences.get(key) === request
    try {
      await call(this.view, "coding.consent", {
        attachmentId: project.attachmentId, duckId, kind, generation: this.generation, enabled,
      }, project.signal)
      if (!current()) return
      const ids = this.opted.get(kind) ?? new Set<string>()
      if (enabled) ids.add(duckId)
      else ids.delete(duckId)
      this.opted.set(kind, ids)
      this.changed()
    } catch (error) {
      if (current()) this.report(error)
    } finally {
      if (current()) this.preferences.delete(key)
    }
  }

  async symbol(action: SymbolAction, offset?: number, signal?: AbortSignal) {
    const project = this.project
    const selected = this.view.editor.selection()
    if (!project || !selected || selected.workspaceId !== project.selection.workspaceId) throw stale()
    const { editor } = this.view
    const folder = editor.workspace(selected.workspaceId)!
    const path = relativePath(folder, selected.path)
    const buffer = editor.buffer(selected.path)
    if (!path || !buffer || !project.selection.paths.includes(path)) throw stale()
    if (!this.languageService) throw new Error("Symbol navigation is unavailable for this language.")
    const version = this.bufferKey
    const capture = await this.capture(signal)
    const input = { ...capture, entry: path }
    const reply = await project.jobs.language(input, action, position(buffer.text, offset ?? selected.from), signal ?? project.signal)
    const active = editor.selection()
    if (project.signal.aborted || signal?.aborted || version !== this.bufferKey ||
      active?.path !== selected.path || active.fileId !== selected.fileId || active.revision !== selected.revision ||
      (offset === undefined && active.from !== selected.from)) throw stale()
    if (action === "completion") return completions(reply)
    if (action === "hover") {
      const detail = description(reply)
      if (offset === undefined) {
        this.result = { input: capture, title: "Symbol", detail }
        this.open("problems")
        this.changed()
      }
      return detail
    }
    const targets = locations(input, reply)
    this.result = { input: capture, title: action === "definition" ? "Definition" : "References", locations: targets }
    this.changed()
    if (action === "definition" && targets.length === 1) await this.reveal(capture, targets[0]!)
    else this.open("problems")
  }

  async reveal(input: CapturedProject, target: Location) {
    const selected = this.project?.selection
    const folder = selected && this.view.editor.workspace(selected.workspaceId)
    const file = input.files.find((item) => item.path === target.path)
    if (!folder || !file) throw stale()
    const latest = await this.capture()
    if (latest.id !== input.id) throw stale()
    const old = input.sources.find((item) => item.path === target.path)
    const source = latest.sources.find((item) => item.path === target.path)
    if (!old || old.fileId !== source?.fileId) throw stale()
    await this.view.editor.open(absolutePath(folder, target.path), offsets(file.content, target))
  }

  currentFile(): AnchorFile | undefined {
    const focus = this.view.editor.selection()
    const selection = this.project?.selection
    if (!selection || !focus || selection.workspaceId !== focus.workspaceId) return
    const folder = this.view.editor.workspace(focus.workspaceId)
    const path = folder && relativePath(folder, focus.path)
    if (!path || !selection.paths.includes(path)) return
    const input = this.live?.input ?? this.project?.runs.output?.input
    const source = input?.sources.find((file) => file.path === path && file.fileId === focus.fileId)
    return {
      roomId: this.view.room.id, workspaceId: focus.workspaceId, path, fileId: focus.fileId,
      inputId: input?.id ?? "", revision: source?.revision ?? "",
    }
  }

  ask = (selection: EditorSelection) => { void this.prepare("ask", selection) }

  async prepare(intent: Preview["intent"], selected = this.view.editor.selection(), root?: ReviewState) {
    if (this.project && !this.project.pins) return
    const request = Symbol()
    this.preparing = request
    try {
      if (!selected || selected.from === selected.to) throw new Error("Select text in the editor first.")
      this.error = undefined
      const project = this.project
      const folder = this.view.editor.workspace(selected.workspaceId)
      if (!folder) throw stale()
      const path = relativePath(folder, selected.path)
      if (!project || selected.workspaceId !== project.selection.workspaceId ||
        !path || !project.selection.paths.includes(path)) {
        this.nextPreview = { intent, selection: selected, root }
        this.selectProject(selected.workspaceId)
        return
      }
      const input = await this.capture()
      const file = fileIn(input, folder.id, this.view.room.id, path)
      const text = input.files.find((source) => source.path === path)!.content
      const live = this.view.editor.buffer(selected.path)
      if (file.fileId !== selected.fileId || live?.revision !== selected.revision || live.text !== text) throw stale()
      const range = { from: selected.from, to: selected.to }
      const anchor = await makeAnchor(file, text, range)
      project.signal.throwIfAborted()
      if (request !== this.preparing) return
      const { inputId, fileId, revision } = file
      const expected = { inputId, fileId, path, revision, range }
      const issues = this.live?.input.id === input.id ? this.live.issues : undefined
      this.preview = {
        intent, root, anchor, text: text.slice(range.from, range.to),
        label: selectionLabel(anchor, text, live.dirty),
        options: availableEvidence(project.runs, input.id),
        evidence: { expected, project: input, diagnostics: issues },
      }
      this.open("problems")
    } catch (error) {
      if (request !== this.preparing) return
      this.report(error)
      this.view.notify(this.error ?? "This selection is unavailable.")
    } finally { this.changed() }
  }

  async share(preview: Preview, recipients: string[], detail: string, include: Set<Extra>) {
    const project = this.project
    if (!project?.pins || this.preview !== preview) return
    const { evidence, label } = selectedEvidence(preview, include, project.runs)
    await project.pins.capture(evidence, preview.anchor, recipients, detail, label,
      () => this.project === project && this.preview === preview)
    if (this.preview === preview) this.preview = undefined
    this.changed()
  }

  async publish(preview: Preview, text: string) {
    if (!this.project?.pins || this.preview !== preview) return
    const { root, anchor } = preview
    const { room, logEpoch } = this.view
    const base = { actionKey: crypto.randomUUID(), roomId: room.id, logEpoch, anchor }
    const state = await call(this.view, "coding.review", {
      attachmentId: this.project.attachmentId,
      input: root ? { ...base, kind: "reattach", rootId: root.rootId, expectedRevision: root.revision }
        : { ...base, kind: "start", text },
    }, this.project.signal)
    if (state.conflict) throw new Error("The review changed. Check the latest thread.")
    this.preview = undefined
    this.view.openThread(state.rootId)
    this.changed()
  }

  review = async (state: ReviewState, action: ReviewCommand, text?: string) => {
    try {
      if (action === "reattach") return await this.prepare("reattach", this.view.editor.selection(), state)
      const project = this.project
      if (!project?.pins || project.selection.workspaceId !== state.anchor.workspaceId) {
        throw new Error("Attach the review's original workspace in Files.")
      }
      const { roomId, logEpoch, revision, rootId } = state
      const base = { roomId, logEpoch, rootId, actionKey: crypto.randomUUID() }
      const result = await call(this.view, "coding.review", {
        attachmentId: project.attachmentId,
        input: action === "reply" ? { ...base, kind: "reply", text: text ?? "" }
          : { ...base, kind: action, expectedRevision: revision },
      }, project.signal)
      if (result.conflict) this.view.notify("Someone updated the thread. Check the latest review.")
    } catch (error) {
      this.view.notify(error instanceof Error ? error.message : "The review could not be updated.")
    }
  }

  async revealReview(state: ReviewState) {
    const anchor = state.anchor
    const folder = this.view.editor.workspace(anchor.workspaceId)
    if (!this.project?.pins || !folder || folder.id !== this.project.selection.workspaceId) throw stale()
    const input = await this.capture()
    const item = input.sources.find((source) => source.fileId === anchor.fileId)
    if (!item) throw stale()
    const source = input.files.find((file) => file.path === item.path)!
    const file = fileIn(input, folder.id, this.view.room.id, item.path)
    const range = await recoverAnchor(anchor, file, source.content)
    this.view.reviewStatus(state.rootId, !range)
    if (!range) throw stale()
    await this.view.editor.open(absolutePath(folder, item.path), range)
  }

  breakpoint(line: number) {
    const file = this.currentFile()
    if (!file || !this.project) return
    const current = this.project.runs.breakpoint
    this.project.runs.breakpoint = current && "path" in current && current.path === file.path && current.line === line
      ? undefined : { path: file.path, line }
    this.changed()
  }

  start(job: Job, sampleRate?: number) {
    if (!this.project) return
    this.error = undefined
    const { runs } = this.project
    this.open(job === "Debug" ? "debug" : job === "Profile" ? "heap" : "output")
    void runs.start(job, sampleRate)
  }
}
