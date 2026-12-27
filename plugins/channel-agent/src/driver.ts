import {
  CHANNEL_AGENT_CAPABILITY,
  CHANNEL_AGENT_DRIVER,
  ChannelAgentConfigSchema,
  type CoreServices,
  type DuckDriver,
  PASS_TO_MODEL,
} from "@duck/contracts"

import { check, decide, JEV_PROVIDER } from "./jev"

/** Jev answers in well under a second; past this the model decides instead. */
export const CHECK_TIMEOUT_MS = 3000

/**
 * The channel agent's turn (§4). The quick check picks the ducks and the message is handed to them
 * with no model call; when it picks none, says the channel should answer, or cannot answer at all,
 * the turn is passed to the model, which answers or hands off with what it knows of the channel.
 */
export function channelAgentDriver(
  services: Pick<CoreServices, "ducks" | "keys" | "log">,
  options: { fetch?: typeof fetch; env?: Record<string, string | undefined> } = {},
): DuckDriver {
  return {
    id: CHANNEL_AGENT_DRIVER,
    async run(input) {
      const granted = input.spec.capabilities.find((grant) => grant.id === CHANNEL_AGENT_CAPABILITY)
      const config = ChannelAgentConfigSchema.parse(granted?.config)
      const ducks = await services.ducks.roster(input.roomId)
      // The saved key first; the environment's is what a developer's shell has.
      const key = (await services.keys?.get(JEV_PROVIDER)) ?? (options.env ?? process.env).OPENROUTER_API_KEY
      if (!key || ducks.length === 0) return PASS_TO_MODEL

      let decision
      try {
        const scores = await check(
          { message: input.instruction, history: input.digest, config, ducks },
          { key, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS), ...(options.fetch ? { fetch: options.fetch } : {}) },
        )
        decision = decide(scores, ducks, config.certainty)
        // The scores are why a duck did or did not answer, so they are kept where that is read.
        await services.ducks.explain({
          roomId: input.roomId,
          conversationId: input.conversationId,
          decision: { scores, certainty: config.certainty },
        })
      } catch (error) {
        services.log.warn("the quick check failed; the model decides", { error: String(error) })
        return PASS_TO_MODEL
      }
      if (decision.kind === "channel") return PASS_TO_MODEL

      const outcome = await services.ducks.handOff({
        roomId: input.roomId,
        conversationId: input.conversationId,
        duckIds: decision.duckIds,
      })
      // Nobody took it: the message must not be lost, so the model answers.
      return outcome.kind === "handed" ? [] : PASS_TO_MODEL
    },
  }
}
