import { describe, expect, test } from "bun:test"
import { CATALOG_COMPONENT_NAMES, catalogPartType } from "@duck/contracts"
import { z } from "zod"

import { VALID_BLOCKS } from "./fixtures"
import { BLOCKS_PROMPT } from "./prompt"
import { parseBlock, postBlock } from "./post-block"

const blockType = z.object({ type: z.string() })

describe("the blocks prompt", () => {
  test("names every catalog block, in the type post_block accepts", () => {
    for (const name of CATALOG_COMPONENT_NAMES) {
      const { type } = blockType.parse(VALID_BLOCKS[name])
      // The type the prompt names is the type a real block of that component carries,
      // and post_block accepts that same block.
      expect(type).toBe(catalogPartType(name))
      expect(postBlock.description).toContain(type)
      expect(postBlock.description).not.toContain("data-<name>")
      expect(BLOCKS_PROMPT).toContain(`- ${type} —`)
      expect("part" in parseBlock(VALID_BLOCKS[name])).toBe(true)
    }
  })

  test("names no type the catalog does not have", () => {
    const named = BLOCKS_PROMPT.match(/^- (\S+) —/gm) ?? []
    const allowed = new Set(CATALOG_COMPONENT_NAMES.map((name) => `- ${catalogPartType(name)} —`))
    expect(named.length).toBe(CATALOG_COMPONENT_NAMES.length)
    for (const entry of named) expect(allowed.has(entry)).toBe(true)
    // A diff is `data-edit`; the guessed spelling must never reach a duck.
    expect(BLOCKS_PROMPT).not.toContain("data-diff")
  })

  test("tells a duck that an answer carries a block", () => {
    expect(BLOCKS_PROMPT).toContain("post_block")
    expect(BLOCKS_PROMPT).toContain("at least one block")
  })
})
