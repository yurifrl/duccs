import { afterAll, beforeAll, expect, test } from "bun:test"
import type { ComposerRef, ReviewState } from "@duck/contracts"
import { act, useState } from "react"

let unregister: () => Promise<void>
beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  unregister = () => GlobalRegistrator.unregister()
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
})
afterAll(async () => unregister())

test("an anchored thread keeps its ordinary reply field and exposes lifecycle controls", async () => {
  const { createRoot } = await import("react-dom/client")
  const { UiProvider, ThreadPanel, Message, authorOf } = await import("../index")
  const container = document.createElement("div")
  const root = createRoot(container)
  const state: ReviewState = {
    rootId: "root", messageId: "reply", roomId: "r", logEpoch: 0, revision: 1, resolved: false,
    anchor: {
      roomId: "r", workspaceId: "w", inputId: "i", fileId: "f", path: "src/demo.ts", revision: "0".repeat(64),
      from: 6, to: 10, selectionLength: 4, selectionDigest: "1".repeat(64), leftLength: 6,
      rightLength: 1, leftDigest: "2".repeat(64), rightDigest: "3".repeat(64),
    },
  }
  const actions: string[] = []
  const author = authorOf("you", undefined)
  const render = async (resolved: boolean) => act(async () => {
    const review = {
      state: { ...state, resolved }, outdated: true,
      onResolve: () => actions.push("resolve"),
      onReopen: () => actions.push("reopen"),
      onReattach: () => actions.push("reattach"),
    }
    root.render(<UiProvider>
      <Message message={{ id: "root", roomId: "r", at: 1, author: "you", parts: [] }}
        author={author} names={[]} replies={1} review={review} onReply={() => actions.push(state.rootId)} />
      <ThreadPanel roomLabel="#room" parent={{ author, when: "now", excerpt: "comment" }}
        replies={[{ author, when: "then", text: "same reply" }]} review={review}
        composer={{ value: "draft", hint: "", onChange: () => {}, onSend: () => actions.push("reply") }}
        onClose={() => {}} />
    </UiProvider>)
  })
  const click = (label: string) => container.querySelector<HTMLElement>(`[aria-label="${label}"]`)!.click()
  try {
    await render(false)
    expect(container.textContent).toContain("same reply")
    expect(container.textContent).toContain("on #room ·")
    expect(container.textContent).toContain("outdated")
    click("Open review on src/demo.ts")
    click("Resolve review")
    click("Reattach to selection")
    await render(true)
    expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="reply"]')!.value).toBe("draft")
    click("Reopen review")
    click("send reply")
    expect(actions).toEqual(["root", "resolve", "reattach", "reopen", "reply"])
  } finally {
    await act(async () => root.unmount())
  }
})

test("a reply is written with the composer: Enter sends, a mention becomes a ref, and a ref is enough", async () => {
  const { createRoot } = await import("react-dom/client")
  const { UiProvider, ThreadPanel, authorOf } = await import("../index")
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  const author = authorOf("you", undefined)
  const sent: { text: string; refs: readonly ComposerRef[] }[] = []
  function Thread() {
    const [value, onChange] = useState("")
    const [refs, onRefsChange] = useState<ComposerRef[]>([])
    return <ThreadPanel roomLabel="#room" parent={{ author, when: "now", excerpt: "comment" }}
      replies={[{ author, when: "then", text: "", refs: [{ kind: "file", id: "src/demo.ts" }, { kind: "duck", id: "mallard" }] }]}
      composer={{
        value, onChange, refs, onRefsChange, hint: "", onSend: () => sent.push({ text: value, refs }),
        ducks: [{ id: "duck_1", name: "Mallard", role: "reviewer" }],
      }}
      onClose={() => {}} />
  }
  const field = () => container.querySelector<HTMLTextAreaElement>('textarea[aria-label="reply"]')!
  const type = (text: string) => act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!
    setter.call(field(), text)
    field().dispatchEvent(new Event("input", { bubbles: true }))
  })
  const enter = () => act(async () => {
    field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
  })
  try {
    await act(async () => root.render(<UiProvider><Thread /></UiProvider>))
    expect(container.textContent).toContain("src/demo.ts")
    expect(container.textContent).toContain("mallard")
    await enter()
    expect(sent).toEqual([])
    await type("plain")
    await enter()
    await type("@mal")
    await enter()
    expect(field().value).toBe("@Mallard ")
    await type("")
    await enter()
    expect(sent).toEqual([{ text: "plain", refs: [] }, { text: "", refs: [{ kind: "duck", id: "duck_1" }] }])
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
