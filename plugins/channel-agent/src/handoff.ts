import { type Capability, CHANNEL_AGENT_CAPABILITY, ChannelAgentConfigSchema, type Tool } from "@duck/contracts"
import { z } from "zod"

const parameters = z.object({
  duckIds: z.array(z.string().min(1)).min(1),
})

/** `hand_off`: the channel gives the message it is answering to ducks, which answer in the channel. */
export const handOff: Tool = {
  name: "hand_off",
  description:
    "Give the message you are answering to one or more ducks of this channel, by id. They answer " +
    "in the channel themselves. Use it when a duck's subject covers the message.",
  parameters,
  afterCrash: "interrupt",
  async execute(args, ctx) {
    const { duckIds } = parameters.parse(args)
    const outcome = await ctx.services.ducks.handOff({
      roomId: ctx.roomId,
      conversationId: ctx.conversationId,
      duckIds,
    })
    return {
      output: outcome.kind === "refused"
        ? outcome.reason
        : `Handed to ${outcome.duckIds.join(", ")}. They answer in the channel; write nothing more about it.`,
    }
  },
}

/** What the channel agent holds: its channel's settings, and the tool that hands a message off. */
export const channelAgentCapability: Capability = {
  id: CHANNEL_AGENT_CAPABILITY,
  description: "The channel's own agent: decides which ducks a message goes to.",
  configSchema: ChannelAgentConfigSchema,
  tools: [handOff],
  promptSection:
    "`hand_off` gives the message to ducks of this channel by id; they answer in the channel themselves.",
  replay: "refused",
}
