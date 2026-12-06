import type { Tool, ToolResult } from "@duck/contracts"
import { z } from "zod"

export const askDuckParameters = z.object({
  duckId: z.string().min(1),
  question: z.string().min(1),
})

/**
 * `ask_duck`: asks one duck in a conversation of its own and parks until the core answers
 * with its output (§4, §5). The chain rules, the child conversation and the roster check all
 * live behind the duck port, so this tool holds no rule the core does not enforce and reads
 * nothing off a conversation id.
 */
export const askDuck: Tool = {
  name: "ask_duck",
  description:
    "Ask another duck in this room a question, in a conversation of its own, and wait for its " +
    "answer. Use it for the duck whose subject this is, not to repeat what you already know.",
  parameters: askDuckParameters,
  afterCrash: "interrupt",
  async execute(args, ctx): Promise<ToolResult> {
    const { duckId, question } = askDuckParameters.parse(args)

    const outcome = await ctx.services.ducks.call({
      roomId: ctx.roomId,
      conversationId: ctx.conversationId,
      duckId,
      question,
      wait: ctx.callId,
    })
    if (outcome.kind === "refused") return { output: outcome.reason }

    return {
      output: `Asked ${outcome.name} in conversation ${outcome.conversationId}; waiting for the answer.`,
      part: { type: "text", text: `Asked ${outcome.name}: ${question}` },
      park: { wait: ctx.callId },
    }
  },
}
