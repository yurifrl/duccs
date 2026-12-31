import { afterAll, beforeAll, expect, test } from "bun:test"
import type { CommandName, CommandPayloads } from "@duck/contracts"
import { act } from "react"

import { openMock } from "../connection/mock"
import { ContextChip } from "./ContextChip"
import { useMessageDrafts } from "./drafts"

let unregister: () => Promise<void>
beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  unregister = () => GlobalRegistrator.unregister()
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
})
afterAll(async () => unregister())

test("a lost receipt keeps the draft, retries once, and a late reply preserves new text", async () => {
  const { createRoot } = await import("react-dom/client")
  const element = document.createElement("div")
  const root = createRoot(element)
  const mock = openMock(() => {}, () => {})
  const sent: CommandPayloads["message.post"][] = []
  const gate = Promise.withResolvers<void>()
  let acceptedId: string | undefined
  async function request<K extends CommandName>(name: K, input: CommandPayloads[K]) {
    const result = await mock.request(name, input)
    if (name === "message.post") {
      sent.push(input as CommandPayloads["message.post"])
      if (sent.length === 1) {
        if (result.ok && result.payload && typeof result.payload === "object" && "messageId" in result.payload) {
          acceptedId = result.payload.messageId
        }
        return { ok: false as const, error: { code: "offline", message: "lost receipt" } }
      }
      await gate.promise
    }
    return result
  }
  let drafts!: ReturnType<typeof useMessageDrafts>
  function Window() {
    drafts = useMessageDrafts("one-pass", request)
    return <output>{drafts.draftFor().text}</output>
  }
  try {
    await act(async () => root.render(<Window />))
    const refs = [{ kind: "file" as const, id: "src/lib.ts" }]
    await act(async () => {
      drafts.updateDraft({ text: "read this" })
      drafts.updateDraft({ refs })
    })
    expect(element.textContent).toBe("read this")
    await act(async () => { expect((await drafts.post(0))?.ok).toBe(false) })
    const messageId = acceptedId
    if (!messageId) throw new Error("No committed message id")
    expect(drafts.draftFor()).toEqual({ text: "read this", refs })
    const sentAgain = drafts.post(1)
    expect(await drafts.post(1)).toBeUndefined()
    await act(async () => drafts.updateDraft({ text: "another thought" }))
    gate.resolve()
    await act(async () => {
      expect(await sentAgain).toEqual({ ok: true, payload: { messageId, logEpoch: 0 } })
    })
    expect(sent).toHaveLength(2)
    expect(sent[0]).toEqual(sent[1])
    expect(drafts.draftFor().text).toBe("another thought")

    await act(async () => drafts.updateDraft({ text: "thread reply" }, acceptedId))
    await act(async () => { expect((await drafts.post(0, acceptedId))?.ok).toBe(true) })
    expect(drafts.draftFor(acceptedId).text).toBe("")
    expect(drafts.draftFor().text).toBe("another thought")
    let releases = 0
    const context = { contextId: "pin", ticket: "once", label: "file", onRelease: () => { releases++ } }
    await act(async () => drafts.updateDraft({ context }))
    await act(async () => { expect((await drafts.post(0))?.ok).toBe(false) })
    expect(drafts.draftFor().context).toBe(context)
    expect(releases).toBe(0)
    const rejected = sent.at(-1)
    await act(async () => { expect((await drafts.post(0, undefined, true))?.ok).toBe(true) })
    expect(releases).toBe(1)
    expect(sent.at(-1)?.sendId).not.toBe(rejected?.sendId)
    expect(sent.at(-1)?.text).toBe("another thought")
    expect(sent.at(-1)?.contextId).toBeUndefined()
    expect(drafts.draftFor().text).toBe("")
    expect(element.textContent).toBe("")
    expect(sent.at(-1)?.sendId).not.toBe(sent[0]?.sendId)
    expect(sent.at(-1)?.ticket).toBeUndefined()
  } finally {
    gate.resolve()
    mock.close()
    await act(async () => root.unmount())
  }
})

test("revocation offers explicit recovery without sending or discarding the draft", async () => {
  const { createRoot } = await import("react-dom/client")
  const element = document.createElement("div")
  const root = createRoot(element)
  const owner = new AbortController()
  const context = { contextId: "pin", ticket: "hidden", label: "main.c", detail: "Ada", signal: owner.signal }
  const actions: string[] = []
  try {
    await act(async () => root.render(<ContextChip context={context} remove={() => actions.push("remove")}
      retry={() => actions.push("preview")} sendWithout={() => actions.push("plain")} />))
    expect(element.textContent).toContain("Ada")
    expect(element.textContent).not.toContain("hidden")
    await act(async () => owner.abort())
    expect(element.textContent).toContain("Context expired")
    expect(element.textContent).not.toContain("Ada")
    expect(actions).toEqual([])
    const buttons = Array.from(element.querySelectorAll("button"))
    for (const button of buttons) button.click()
    expect(actions).toEqual(["preview", "plain", "remove"])
  } finally { await act(async () => root.unmount()) }
})

test("the preview refuses conflicting content, stale epochs, missing roots, and private calls", async () => {
  const mock = openMock(() => {}, () => {})
  const roomId = "one-pass"
  const post = { roomId, text: "question", sendId: crypto.randomUUID(), logEpoch: 0 }
  try {
    const result = await mock.request("message.post", post)
    expect(result.ok).toBe(true)
    expect(await mock.request("message.post", { ...post, text: "different" }))
      .toMatchObject({ ok: false, error: { code: "conflict" } })
    await mock.request("room.clear", { roomId })
    expect(await mock.request("message.post", post)).toMatchObject({ ok: false, error: { code: "stale" } })
    expect(await mock.request("message.post", { ...post, logEpoch: 1, threadRoot: "missing" }))
      .toMatchObject({ ok: false, error: { code: "stale" } })
    expect(await mock.invoke("coding.capture", {})).toMatchObject({ ok: false, error: { code: "unavailable" } })
  } finally {
    mock.close()
  }
})

test("posting a file waits for its save and preserves the composer on conflict", async () => {
  const { createRoot } = await import("react-dom/client")
  const root = createRoot(document.createElement("div"))
  const mock = openMock(() => {}, () => {})
  const sent: string[] = []
  const saved = Promise.withResolvers<boolean>()
  let drafts!: ReturnType<typeof useMessageDrafts>
  function Window() {
    drafts = useMessageDrafts("one-pass", (op, input) => {
      sent.push(op)
      return mock.request(op, input)
    }, paths => {
      expect(paths).toEqual(["example.ts"])
      return saved.promise
    })
    return null
  }
  try {
    await act(async () => root.render(<Window />))
    const refs = [{ kind: "file" as const, id: "example.ts" }]
    await act(async () => drafts.updateDraft({ text: "Review", refs }))
    const pending = drafts.post(0)
    expect(sent).toEqual([])
    saved.resolve(false)
    expect(await pending).toMatchObject({ ok: false, error: { code: "stale" } })
    expect(sent).toEqual([])
    expect(drafts.draftFor()).toEqual({ text: "Review", refs })
  } finally {
    saved.resolve(false)
    mock.close()
    await act(async () => root.unmount())
  }
})
