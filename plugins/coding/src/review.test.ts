import { type CoreServices, type ReviewInput, type ReviewState, sha256Text, type ToolContext } from "@duck/contracts"
import { expect, test } from "bun:test"

import { makeAnchor } from "./anchors"
import { reviewTool } from "./review"

test("publishing uses only the authenticated origin, one key per logical call, and a captured range", async () => {
  const source = "private marker"
  const roomId = "r"
  const anchor = await makeAnchor({
    roomId, workspaceId: "w", inputId: "i", fileId: "f", revision: await sha256Text(source), path: "main.rs",
  }, source, { from: 0, to: 7 })
  const committed = new Map<string, ReviewState>()
  const actions: ReviewInput[] = []
  const reviews: CoreServices["reviews"] = {
    async append(input, author) {
      expect(author).toBe("duck")
      actions.push(input)
      const messageId = crypto.randomUUID()
      const rootId = input.kind === "start" ? messageId : input.rootId
      const state = committed.get(input.actionKey) ?? { messageId, rootId, roomId, revision: 0, logEpoch: 2, anchor, resolved: false }
      committed.set(input.actionKey, state)
      return state
    },
  }
  const origin = { id: "msg", roomId, author: "you", at: 1, parts: [] }
  const ctx: ToolContext = {
    origin: { id: origin.id, roomId, kind: "message", message: origin },
    duckId: "duck", conversationId: "private", callId: "a", roomId, protected: true,
    capabilityId: "coding.review", mounts: {}, progress() {}, services: { reviews } as CoreServices,
  }
  const tool = reviewTool(async () => ({ anchor, logEpoch: 2 }))
  const call = { text: "public" }
  const first = await tool.execute(call, ctx)
  expect(await tool.execute(call, ctx)).toEqual(first)
  const second = await tool.execute(call, { ...ctx, callId: "b" })
  expect(first.output).not.toBe(second.output)
  await tool.execute({ ...call, rootId: first.output }, { ...ctx, callId: "c" })
  expect(actions.at(-1)).toMatchObject({ kind: "reply", rootId: first.output, roomId, logEpoch: 2 })
  expect(JSON.stringify(actions)).not.toContain(source)
  expect(committed.size).toBe(3)
  for (const denied of [{ protected: false }, { capabilityId: "coding.language" }, { roomId: "other" }, { signal: AbortSignal.abort() }]) {
    await expect(tool.execute(call, { ...ctx, ...denied })).rejects.toMatchObject({ code: "forbidden" })
  }
  await expect(tool.execute({ ...call, path: "other" }, ctx)).rejects.toThrow()
  expect(actions).toHaveLength(4)
})
