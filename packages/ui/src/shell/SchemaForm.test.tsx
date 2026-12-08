import { describe, expect, test } from "bun:test"
import type { ReactNode } from "react"
import { renderToString as renderReact } from "react-dom/server"

import { UiProvider } from "../provider"
import { SchemaForm } from "./SchemaForm"

/**
 * The form's depth cap (F12): `MAX_DEPTH` 3 is a local constant in `SchemaForm.tsx`,
 * not a value `limits.ts` owns, and below it a nested object stops being a form and
 * becomes one text field holding `String(value)`. This net pins where the cap bites,
 * so a fix that moves it into the shared limits — or raises it — has to say so here.
 */
function render(node: ReactNode): string {
  return renderReact(<UiProvider>{node}</UiProvider>)
}

describe("SchemaForm's depth cap (F12)", () => {
  test("objects nested under the cap are still drawn as fields", () => {
    const schema = {
      type: "object",
      properties: {
        one: {
          type: "object",
          title: "one",
          properties: { leaf: { type: "string", title: "leaf" } },
        },
      },
    }

    const html = render(
      <SchemaForm schema={schema} value={{ one: { leaf: "deep" } }} onChange={() => {}} />,
    )

    expect(html).toContain('aria-label="leaf"')
    expect(html).toContain("deep")
  })

  test("the object at depth 3 collapses into a text field holding [object Object]", () => {
    const schema = {
      type: "object",
      properties: {
        one: {
          type: "object",
          title: "one",
          properties: {
            two: {
              type: "object",
              title: "two",
              properties: {
                three: {
                  type: "object",
                  title: "three",
                  properties: {
                    four: {
                      type: "object",
                      title: "four",
                      properties: { five: { type: "string", title: "five" } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    }
    const value = { one: { two: { three: { four: { five: "leaf" } } } } }

    const html = render(<SchemaForm schema={schema} value={value} onChange={() => {}} />)

    // The cap's symptom: an object offered as editable text, stringified.
    expect(html).toContain('aria-label="four"')
    expect(html).toContain("[object Object]")
    // Its children never reach the form, so this field cannot be edited at all.
    expect(html).not.toContain('aria-label="five"')
  })
})
