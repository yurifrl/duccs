import { describe, expect, test } from "bun:test"
import { renderToString } from "react-dom/server"

import { UiProvider } from "../provider"
import { type RoomTab, TabStrip } from "./TabStrip"

const NOOP = () => undefined

/** How many rules the strip draws between its tabs: an element hidden from the tree, 1px wide. */
function rules(tabs: readonly RoomTab[]): number {
  const markup = renderToString(
    <UiProvider>
      <TabStrip tabs={tabs} tab="chat" onTab={NOOP} onClearDot={NOOP} />
    </UiProvider>,
  )
  return markup.match(/<div[^>]*aria-hidden="true"[^>]*>/g)?.length ?? 0
}

describe("the tab strip's rule", () => {
  test("parts the channel's own tabs from the ducks' tabs, once (§6)", () => {
    expect(
      rules([
        { id: "chat", label: "chat" },
        { id: "files", label: "files" },
        { id: "notes", label: "notes", ducks: true },
        { id: "sketch", label: "sketch", ducks: true },
      ]),
    ).toBe(1)
  })

  test("is not drawn when no duck has a tab (§6)", () => {
    expect(
      rules([
        { id: "chat", label: "chat" },
        { id: "files", label: "files" },
      ]),
    ).toBe(0)
  })
})
