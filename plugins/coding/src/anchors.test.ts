import { ChangeSet } from "@codemirror/state"
import { sha256Text } from "@duck/contracts"
import { expect, test } from "bun:test"

import { makeAnchor, mapReviewRange, recoverAnchor, reviewDecorations, type AnchorFile } from "./anchors"

const file = async (text: string): Promise<AnchorFile> => ({
  roomId: "r", fileId: "f", path: "src/a.ts", workspaceId: "w", inputId: "i",
  revision: await sha256Text(text.replace(/\r\n?/g, "\n")),
})

test("fingerprints use normalized UTF-16 offsets and leave no source in the anchor", async () => {
  const text = "name\r\n\t😀 name\r\n"
  const current = await file(text)
  const anchor = await makeAnchor(current, text, { from: 9, to: 13 })
  expect(anchor.selectionDigest).toBe(await sha256Text("name"))
  expect(anchor.leftLength).toBe(9)
  expect(anchor.rightLength).toBe(1)
  expect(JSON.stringify(anchor)).not.toContain("name")
  expect(await recoverAnchor(anchor, current, text)).toEqual({ from: 9, to: 13 })
  for (const range of [{ from: 6, to: 7 }, { from: 7, to: 8 }, { from: -1, to: 3 }, { from: 3, to: 3 }, { from: 3, to: 30 }]) {
    await expect(makeAnchor(current, text, range)).rejects.toMatchObject({ code: "invalid" })
  }
  await expect(makeAnchor(current, text + "x", { from: 0, to: 1 })).rejects.toMatchObject({ code: "stale" })
})

test("boundary insertions stay out and interior edits, replacement and deletion invalidate", async () => {
  const text = "before a target after"
  const range = { from: 9, to: 15 }
  const change = (from: number, to: number, insert = "") => mapReviewRange(
    range, ChangeSet.of({ from, to, insert }, text.length),
  )
  expect(change(9, 9, "!")).toEqual({ from: 10, to: 16 })
  expect(change(15, 15, "!")).toEqual(range)
  expect(change(0, 2)).toEqual({ from: 7, to: 13 })
  expect(change(9, 15)).toBeUndefined()
  expect(change(10, 11, "a")).toBeUndefined()
  expect(change(11, 11, "X")).toBeUndefined()
  const original = await file(text)
  const anchor = await makeAnchor(original, text, range)
  expect(await recoverAnchor(anchor, original, text)).toEqual(range)
})

test("a live margin opens the same root, invalidates on replacement and restores on undo", async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  const { EditorView } = await import("@codemirror/view")
  const text = "one target two"
  const current = await file(text)
  const anchor = await makeAnchor(current, text, { from: 4, to: 10 })
  const root = { rootId: "root", messageId: "root", roomId: current.roomId, logEpoch: 0, revision: 0, resolved: false, anchor }
  const states: boolean[] = []
  const opened: string[] = []
  let updated = Promise.withResolvers<void>()
  const view = new EditorView({
    doc: text,
    parent: document.body,
    extensions: [reviewDecorations(() => [root], () => current, (id) => opened.push(id), (id, outdated) => {
      expect(id).toBe(root.rootId)
      states.push(outdated)
      updated.resolve()
    })],
  })
  const marker = () => document.querySelector<HTMLButtonElement>("button[data-review-root]")
  try {
    await updated.promise
    expect(marker()?.dataset.reviewRoot).toBe(root.rootId)
    marker()?.click()
    expect(opened).toEqual([root.rootId])
    expect(view.state.doc.toString()).toBe(text)

    updated = Promise.withResolvers<void>()
    view.dispatch({ changes: { from: 4, insert: "!" } })
    await updated.promise
    expect(document.querySelector(".cm-review-open")?.textContent).toBe("target")
    updated = Promise.withResolvers<void>()
    view.dispatch({ changes: { from: 5, to: 11, insert: "gone" } })
    await updated.promise
    expect(marker()).toBeNull()

    updated = Promise.withResolvers<void>()
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
    await updated.promise
    expect(states).toEqual([false, false, true, false])
    expect(marker()?.dataset.reviewRoot).toBe(root.rootId)
    expect(view.state.doc.toString()).toBe(text)
  } finally {
    view.destroy()
    await GlobalRegistrator.unregister()
  }
})

test("reload requires a unique complete fingerprint and a verified identity across a rename", async () => {
  const text = "a".repeat(50) + "word" + "b".repeat(50)
  const anchor = await makeAnchor(await file(text), text, { from: 50, to: 54 })
  const changed = "prefix" + text
  const current = await file(changed)
  expect(anchor.leftLength).toBe(32)
  expect(anchor.rightLength).toBe(32)
  expect(await recoverAnchor(anchor, { ...current, path: "moved.ts" }, changed)).toEqual({ from: 56, to: 60 })
  for (const other of [{ roomId: "r2" }, { workspaceId: "w2" }, { fileId: "f2" }, { revision: anchor.revision }]) {
    expect(await recoverAnchor(anchor, { ...current, ...other }, changed)).toBeUndefined()
  }
  for (const source of [text + text, text.replace("word", ""), text.replace("word", "lost"), text.replace("wordb", "wordx")]) {
    expect(await recoverAnchor(anchor, await file(source), source)).toBeUndefined()
  }
})
