import { expect, test } from "bun:test"
import {
  CODING_VERSION, type CodingAnswer, type CodingRead, type ComposerContext, type PrivateEvent, sha256Text,
} from "@duck/contracts"

import { sharing } from "./sharing"
import { makeAnchor } from "./anchors"
import type { Runs } from "./builds"
import { availableEvidence, type Preview, selectedEvidence, selectionLabel } from "./preview"

async function example() {
  const text = "int n;\nn++;\n"
  const revision = await sha256Text(text)
  const path = "main.c", fileId = "identity", inputId = "f".repeat(64)
  const range = { from: 7, to: 8 }
  const anchor = await makeAnchor({ roomId: "room", workspaceId: "project", path, fileId, inputId, revision }, text, range)
  const buildId = "build"
  const runs = {
    output: { input: { id: inputId }, result: {
      inputId, buildId, diagnostics: [], run: { id: "run", stdout: "private", stderr: "", exitCode: 0 },
    } },
    paused: { state: { id: "stop" }, launch: { build: { id: buildId }, session: { closed: false } } },
    heap: { report: { id: "report" } },
  } as unknown as Runs
  const preview: Preview = {
    intent: "ask", text: "n", label: selectionLabel(anchor, text, true), anchor,
    options: availableEvidence(runs, inputId),
    evidence: {
      expected: { inputId, fileId, revision, path, range },
      project: {
        id: inputId, bytes: text.length, language: "c", entry: path,
        files: [{ path, content: text }], sources: [{ path, fileId, revision }],
      },
    },
  }
  return { runs, preview }
}

test("the chip names the unsaved line. Optional results are never attached implicitly", async () => {
  const { preview, runs } = await example()
  expect(preview.label).toBe("main.c · Line 2 · Unsaved")
  const bare = selectedEvidence(preview, new Set(), runs)
  expect(bare.evidence).toEqual(preview.evidence)
  const shared = selectedEvidence(preview, new Set(["debug"]), runs)
  expect(shared.evidence.expected.stop).toBe("stop")
  expect(shared.label).toContain("Stop stop")
  expect(shared.evidence.build).toBeUndefined()
  expect(shared.evidence.heap).toBeUndefined()
  expect(shared.evidence.expected.runId).toBeUndefined()
  expect(preview.evidence.expected.stop).toBeUndefined()
  expect(availableEvidence(runs, "different-input").debug).toBeUndefined()
})

test("a changed debugger stop, run or imported heap report cannot replace the preview", async () => {
  const { preview, runs } = await example()
  const all = selectedEvidence(preview, new Set(["build", "debug", "heap"]), runs)
  expect(all.evidence.expected).toMatchObject({ runId: "run", stop: "stop", reportId: "report" })
  runs.paused = { ...runs.paused!, state: { ...runs.paused!.state, id: "new" } }
  runs.heap = { ...runs.heap!, report: { ...runs.heap!.report, id: "new" } }
  for (const kind of ["debug", "heap"] as const) {
    expect(() => selectedEvidence(preview, new Set([kind]), runs)).toThrow("changed")
  }
  runs.output!.result = { ...runs.output!.result, buildId: "new" }
  expect(() => selectedEvidence(preview, new Set(["build"]), runs)).toThrow("changed")
  expect(selectedEvidence(preview, new Set(), runs).evidence).toEqual(preview.evidence)
})

async function captureWindow() {
  const { preview } = await example()
  const scope = new AbortController()
  let attached: ComposerContext | undefined
  let handle: ((event: PrivateEvent) => void) | undefined
  const released: unknown[] = []
  let next = Promise.withResolvers<CodingAnswer>()
  const pins = sharing({
    compose: (context) => { attached = context },
    onPrivate(fn) {
      handle = fn
      return () => { handle = undefined }
    },
    async invoke(name, input) {
      if (name === "coding.answer") next.resolve(input as CodingAnswer)
      if (name === "coding.release") released.push(input)
      if (name === "coding.changed") return { ok: true, payload: { accepted: true } }
      if (name === "coding.capture") return { ok: true, payload: {
        contextId: "private", ticket: "one-use", recipients: ["ada"],
        claimBy: Date.now() + 30_000, expiresAt: Date.now() + 300_000,
      } }
      return { ok: true, payload: null }
    },
  }, "project", { language: async () => { throw new Error("Unexpected language query") } }, scope.signal)
  const { evidence, anchor } = preview
  const capture = (active: () => boolean) => pins.capture(evidence, anchor, ["ada"], "Ada", preview.label, active)
  function query(action: CodingRead, ticket = "one-use", args: unknown = {}) {
    next = Promise.withResolvers<CodingAnswer>()
    handle?.({ type: "plugin.request", pluginId: "coding", payload: {
      requestId: crypto.randomUUID(), version: CODING_VERSION, attachmentId: "project", turnId: "protected",
      deadline: Date.now() + 10_000, expected: evidence.expected, action, ticket, args,
    } })
    return next.promise.then((answer) => answer.result)
  }
  return { attached: () => attached, released, pins, scope, capture, query, evidence,
    revoke: () => handle?.({ type: "plugin.cancel", pluginId: "coding", payload: { contextId: "private" } }) }
}

test("closing a preview during capture releases the ticket without replacing the composer", async () => {
  const capture = await captureWindow()
  try {
    await capture.capture(() => false)
    expect(capture.attached()).toBeUndefined()
    expect(capture.released).toEqual([{ attachmentId: "project", contextId: "private" }])
    expect(await capture.query("context")).toMatchObject({ ok: false, error: { code: "expired" } })
  } finally { capture.scope.abort() }
})

test("the active draft receives the claim deadline and loses access as soon as the host cancels", async () => {
  const capture = await captureWindow()
  try {
    await capture.capture(() => true)
    const draft = capture.attached()!
    expect(draft.claimBy).toBeGreaterThan(Date.now())
    expect(draft.signal?.aborted).toBe(false)
    expect(await capture.query("context")).toEqual({ ok: true, payload: { text: "n", range: { from: 7, to: 8 } } })
    capture.revoke()
    expect(draft.signal?.aborted).toBe(true)
    expect(await capture.query("context")).toMatchObject({ ok: false, error: { code: "expired" } })
  } finally { capture.scope.abort() }
})

test("an automatic failure keeps just the original answer, with no access to context or unrelated pages", async () => {
  const { scope, pins, evidence, query } = await captureWindow()
  const change = { attachmentId: "project", inputId: evidence.expected.inputId, kind: "diagnostic" as const,
    diagnosticId: "error-id", generation: 3, eventId: "event", cause: "edit" as const, evidence: evidence.expected }
  const diagnostics = [{ message: "unknown name", severity: "error" as const }]
  try {
    await pins.notify(change, { ...evidence, diagnostics })
    diagnostics[0]!.message = "different input"
    expect(await query("diagnostics", "event")).toEqual({
      ok: true, payload: { diagnostics: [{ message: "unknown name", severity: "error" }] },
    })
    expect(await query("context", "event")).toMatchObject({ ok: false, error: { code: "forbidden" } })
    expect(await query("diagnostics", "event", { offset: 1 })).toMatchObject({ ok: false, error: { code: "forbidden" } })
    await pins.notify({ ...change, eventId: "old", generation: 2, cause: "recovered" })
    expect((await query("diagnostics", "event")).ok).toBe(true)
    await pins.notify({ ...change, eventId: "cleared", generation: 4, cause: "recovered" })
    expect(await query("diagnostics", "event")).toMatchObject({ ok: false, error: { code: "expired" } })
  } finally { scope.abort() }
})
