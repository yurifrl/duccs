import { describe, expect, test } from "bun:test"
import { renderToString } from "react-dom/server"
import type { ConnectionState } from "@duck/contracts"

import { UiProvider } from "../provider"
import { Rail } from "./Rail"

const NOOP = () => undefined

/** The one light's label: what the rail says the connection is. */
function label(connection: ConnectionState, detail?: string): string {
  const markup = renderToString(
    <UiProvider>
      <Rail
        section="channels"
        connection={connection}
        {...(detail === undefined ? {} : { detail })}
        onSection={NOOP}
      />
    </UiProvider>,
  )
  const found = markup.match(/<[^>]*aria-label="(refused[^"]*|connected|connecting|not connected)"[^>]*>/)
  if (found === null) throw new Error("no connection light")
  return found[1] as string
}

describe("the rail's connection light", () => {
  test("names each state it can show (§11)", () => {
    expect(label("live")).toBe("connected")
    expect(label("connecting")).toBe("connecting")
    expect(label("offline")).toBe("not connected")
  })

  test("a refusal shows the reason the core gave (§11)", () => {
    expect(label("refused", "auth refused: the token did not match")).toBe(
      "refused: auth refused: the token did not match",
    )
  })

  test("a refusal with no reason keeps the fixed sentence (§11)", () => {
    expect(label("refused")).toBe("refused: the core will not serve this client")
  })
})
