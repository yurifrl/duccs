import { describe, expect, test } from "bun:test"
import { renderToString } from "react-dom/server"

import { UiProvider } from "../provider"
import { CreateChannel } from "./CreateChannel"
import { MessageDuck } from "./MessageDuck"

const NOOP = () => {}
const DUCKS = [
  { id: "duck", name: "Duck", title: "rubber duck", tint: "duck" as const },
  { id: "syntax", name: "Syntax", title: "syntax helper", tint: "syn" as const },
]

/** The opening tag of the row with this accessible name. */
function row(html: string, label: string) {
  const at = html.indexOf(`aria-label="${label}"`)
  if (at < 0) throw new Error(`no row "${label}"`)
  return html.slice(html.lastIndexOf("<", at), html.indexOf(">", at))
}

describe("the list of ducks two dialogs share", () => {
  test("a new channel takes several: each row is a checkbox, on for the ducks that start in it", () => {
    const html = renderToString(
      <UiProvider>
        <CreateChannel ducks={DUCKS} initialDuckIds={["duck"]} onCreate={async () => undefined} onClose={NOOP} />
      </UiProvider>,
    )
    expect(html).toContain('aria-label="create a channel"')
    expect(row(html, "add Duck to this channel")).toContain('role="checkbox"')
    expect(row(html, "add Duck to this channel")).toContain('aria-checked="true"')
    expect(row(html, "add Syntax to this channel")).toContain('aria-checked="false"')
    expect(html).toContain('aria-label="create channel"')
  })

  test("a direct message takes one: each row is a button, with nothing to confirm", () => {
    const html = renderToString(
      <UiProvider>
        <MessageDuck ducks={DUCKS} onMessage={NOOP} onClose={NOOP} />
      </UiProvider>,
    )
    expect(html).toContain('aria-label="start a direct message"')
    expect(row(html, "message Syntax")).toContain('role="button"')
    expect(html).not.toContain('role="checkbox"')
  })

  test("with no ducks it says where to get one", () => {
    const html = renderToString(
      <UiProvider>
        <MessageDuck ducks={[]} onMessage={NOOP} onClose={NOOP} />
      </UiProvider>,
    )
    expect(html).toContain("You have no ducks yet.")
  })
})
