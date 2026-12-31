import { describe, expect, test } from "bun:test"
import { CANVAS_RENDERERS, type Renderer, tabTypeOf } from "@duck/contracts"
import { z } from "zod"

import { createCanvasCapability } from "./index"
import { canvasPrompt } from "./prompt"
import { asRendererInput } from "./renderer"

const fake: Renderer = {
  id: "fixture",
  renderer: "json-render",
  components: [],
  source: z.string(),
  patchInput: z.string(),
  prompt: () => "the renderer's own instructions",
  validate: () => [],
  patch: (_, source) => ({ source, errors: [] }),
  elementIds: () => [],
}
const registry = { get: (id: string) => id === fake.renderer ? fake : undefined }

describe("the capability", () => {
  test("derives tab types and title settings from the configured canvas renderers", () => {
    const built = createCanvasCapability(registry)
    expect(built.id).toBe("canvas")
    expect(built.tabTypes).toEqual(CANVAS_RENDERERS.map((renderer) => tabTypeOf(renderer)))
    for (const renderer of CANVAS_RENDERERS) {
      expect(built.configSchema.parse({ renderer, titles: { [renderer]: " name ", html: "other" } }))
        .toEqual({ renderer, titles: { [renderer]: "name" } })
    }
    expect(built.configSchema.safeParse({ renderer: "html" }).success).toBe(false)
    expect(built.configSchema.safeParse({}).success).toBe(false)
  })

  test("embeds the registered renderer's own language in the prompt", () => {
    const text = canvasPrompt({ renderer: fake.renderer }, registry)
    expect(text).toContain("CANVAS LANGUAGE (json-render)")
    expect(text).toContain(fake.prompt())
  })

  test("keeps the rules when no renderer answers", () => {
    const text = canvasPrompt({ renderer: "openui" }, registry)
    expect(text).toContain("Identical titles create separate pages")
    expect(text).toContain("no renderer registered yet")
    expect(text).not.toContain(fake.prompt())
  })
})

describe("a structured argument sent as its JSON text", () => {
  const accepts = (candidate: unknown) => typeof candidate === "object" && candidate !== null

  test("is read as the value it spells when the renderer refuses the string", () => {
    expect(asRendererInput('{"root":"a"}', accepts)).toEqual({ root: "a" })
  })

  test("stays a string when the renderer takes text, or when it is not JSON", () => {
    expect(asRendererInput("root = Stack([])", (candidate) => typeof candidate === "string")).toBe("root = Stack([])")
    expect(asRendererInput("not json", accepts)).toBe("not json")
  })
})
