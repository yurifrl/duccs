import {
  CommandError, type ReviewAnchor, type ReviewInput, sha256Text, type Tool, type ToolContext,
} from "@duck/contracts"
import { z } from "zod"

const args = z.strictObject({
  text: z.string().trim().min(1),
  rootId: z.string().min(1).optional().describe("Reply to this existing review. Omit to start at the captured selection."),
})

type ReviewAuthorization = (ctx: ToolContext, action: "review") => Promise<{
  anchor: ReviewAnchor
  logEpoch: number
}>

/** One explicit public comment per call. The model never supplies an identity, path or range. */
export function reviewTool(authorize: ReviewAuthorization): Tool {
  return {
    name: "coding_review",
    description: "Publish this text to the room as a code review or reply. Never include private source or values.",
    protected: true,
    afterCrash: "interrupt",
    parameters: args,
    async execute(raw, ctx) {
      const { origin, duckId, callId, roomId, services } = ctx
      if (!ctx.protected || ctx.capabilityId !== "coding.review" || !services.reviews ||
        origin?.kind !== "message" || origin.roomId !== roomId || !callId || ctx.signal?.aborted) {
        throw new CommandError("forbidden", "A review needs a live, authorized selection.")
      }
      const { text, rootId } = args.parse(raw)
      // A call publishes exactly one action (ordinal zero), even when delivery retries.
      const actionKey = await sha256Text(JSON.stringify([origin.id, duckId, callId, 0]))
      const { anchor, logEpoch } = await authorize(ctx, "review")
      if (anchor.roomId !== roomId || ctx.signal?.aborted) throw new CommandError("stale", "This selection expired.")
      const base = { roomId, logEpoch, actionKey, text }
      const input: ReviewInput = rootId === undefined
        ? { ...base, kind: "start", anchor }
        : { ...base, kind: "reply", rootId }
      const { messageId } = await services.reviews.append(input, duckId)
      return { output: messageId }
    },
  }
}
