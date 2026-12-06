import type { Capability, MessagePart, Tool, ToolResult } from "@duck/contracts"
import { z } from "zod"

export const askUserParameters = z.object({
  question: z.string().min(1),
  /** The answers you would offer, when a choice is clearer than free text. */
  options: z.array(z.string().min(1)).optional(),
})

/** The part the room shows while the call is parked: the question, and any options under it. */
function questionPart(question: string, options: string[] | undefined): MessagePart {
  const lines = options?.length ? [question, "", ...options.map((option) => `- ${option}`)] : [question]
  return { type: "text", text: lines.join("\n") }
}

export const askUser: Tool = {
  name: "ask_user",
  description:
    "Ask the person a question and wait for the answer. Use it when their answer changes what you " +
    "do next, not for confirmation of what you already said.",
  parameters: askUserParameters,
  afterCrash: "interrupt",
  async execute(args, ctx): Promise<ToolResult> {
    const { question, options } = askUserParameters.parse(args)
    return {
      output: "Waiting for the answer.",
      part: questionPart(question, options),
      // The call id is unique per call, so it is the key the answer comes back on (§5).
      park: { wait: ctx.callId },
    }
  },
}

export const askCapability: Capability = {
  id: "ask",
  description: "Ask the person a question and wait for their answer.",
  configSchema: z.object({}),
  tools: [askUser],
  promptSection: [
    "`ask_user` asks the person a question and waits for the answer. Ask when the answer changes",
    "what you do next: which file they mean, which of two designs they want. Offer the options you",
    "can see instead of asking them to type a paragraph, and never ask them to confirm what you",
    "already showed.",
  ].join("\n"),
  replay: "recorded",
}
