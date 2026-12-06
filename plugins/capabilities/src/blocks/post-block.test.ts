import { describe, expect, test } from "bun:test"
import { CATALOG_COMPONENT_NAMES, MessagePartSchema } from "@duck/contracts"
import { z } from "zod"

import { callContext, fakeCore } from "../test-support"
import { VALID_BLOCKS } from "./fixtures"
import { parseBlock, postBlock } from "./post-block"

const blockShape = z.object({ type: z.string(), data: z.unknown() })

describe("post_block", () => {
  test("accepts one valid block of every catalog type", () => {
    for (const name of CATALOG_COMPONENT_NAMES) {
      const parsed = parseBlock(VALID_BLOCKS[name])
      expect({ name, error: "error" in parsed ? parsed.error : undefined }).toEqual({
        name,
        error: undefined,
      })
      if ("error" in parsed) throw new Error(parsed.error)
      // The part a block becomes is one the contracts accept, so the room can render it.
      expect(MessagePartSchema.safeParse(parsed.part).success).toBe(true)
    }
  })

  test("turns the text component into a text part", () => {
    const parsed = parseBlock(VALID_BLOCKS.text)
    if ("error" in parsed) throw new Error(parsed.error)
    expect(parsed.part).toEqual({ type: "text", text: "The router retries twice." })
  })

  test("explains an invalid block instead of failing", () => {
    const parsed = parseBlock({ type: "data-table", data: { columns: "not a list" } })
    if (!("error" in parsed)) throw new Error("a table without columns must be refused")
    expect(parsed.error).toContain("post_block needs one catalog block")
    expect(parsed.error).toContain("data-table")
    expect(parsed.error).toContain("columns")
  })

  test("explains an unknown type", () => {
    const parsed = parseBlock({ type: "data-nope", data: {} })
    if (!("error" in parsed)) throw new Error("an unknown type must be refused")
    expect(parsed.error).toContain("post_block needs one catalog block")
    expect(parsed.error).toContain("data-nope")
  })

  test("explains a value that is not a block at all", () => {
    for (const value of [undefined, null, 42, "text", []]) {
      const parsed = parseBlock(value)
      expect("error" in parsed).toBe(true)
    }
  })

  test("reads a block a provider sent as JSON text", () => {
    const parsed = parseBlock(JSON.stringify(VALID_BLOCKS.text))
    if ("error" in parsed) throw new Error(parsed.error)
    expect(parsed.part).toEqual({ type: "text", text: "The router retries twice." })
  })

  test("returns the block as the call's part", async () => {
    const block = blockShape.parse(VALID_BLOCKS.summary)
    const result = await postBlock.execute({ block }, callContext(fakeCore()))
    expect(result.part?.type).toBe(block.type)
    expect(result.output).toContain(block.type)
  })

  test("returns the readable error as the call's output", async () => {
    const result = await postBlock.execute(
      { block: { type: "data-table" } },
      callContext(fakeCore()),
    )
    expect(result.part).toBeUndefined()
    expect(result.output).toContain("post_block needs one catalog block")
  })
})
