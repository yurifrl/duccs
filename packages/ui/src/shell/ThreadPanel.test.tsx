import { afterAll, beforeAll, expect, test } from "bun:test"
import { type ReviewState } from "@duck/contracts"
import { act } from "react"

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
      <ThreadPanel roomName="room" parent={{ author, when: "now", excerpt: "comment" }}
        replies={[{ author, when: "then", text: "same reply" }]} review={review}
        value="draft" onChange={() => {}} onReply={() => actions.push("reply")} onClose={() => {}} />
    </UiProvider>)
  })
  const click = (label: string) => container.querySelector<HTMLElement>(`[aria-label="${label}"]`)!.click()
  try {
    await render(false)
    expect(container.textContent).toContain("same reply")
    expect(container.textContent).toContain("outdated")
    click("Open review on src/demo.ts")
    click("Resolve review")
    click("Reattach to selection")
    await render(true)
    expect(container.querySelector<HTMLInputElement>('[aria-label="thread reply"]')!.value).toBe("draft")
    click("Reopen review")
    click("send reply")
    expect(actions).toEqual(["root", "resolve", "reattach", "reopen", "reply"])
  } finally {
    await act(async () => root.unmount())
  }
})
