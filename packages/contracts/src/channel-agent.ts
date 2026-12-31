import { z } from "zod"

import { DEFAULT_DUCK_LIMITS, type DuckSpec } from "./duck"
import { DEFAULT_CHANNEL_CERTAINTY } from "./limits"
import type { Room } from "./room"

/**
 * The channel agent (§4): the channel's own member, which decides who a message goes to. It is not
 * a duck in the library and is not in a channel's roster; a channel has it when its settings turn it
 * on, and everything it is comes from the channel. This file is the one home of that derivation.
 */

/** The id the channel agent answers under in every channel. No library duck may take it. */
export const CHANNEL_AGENT_ID = "channel"

/** The driver that runs it and the capability that carries its settings and its hand-off tool. */
export const CHANNEL_AGENT_DRIVER = "channel-agent"
export const CHANNEL_AGENT_CAPABILITY = "channel-agent"

/** What the channel tells its agent: the capability's config, read by its driver. */
export const ChannelAgentConfigSchema = z.strictObject({
  /** What the channel is for. */
  description: z.string(),
  /** The person's own rules, in plain words. */
  rules: z.array(z.string()),
  /** How sure the quick check must be before a duck wakes, from 0 to 1. */
  certainty: z.number().min(0).max(1),
})
export type ChannelAgentConfig = z.infer<typeof ChannelAgentConfigSchema>

/** Whether the channel's agent is on. */
export function hasChannelAgent(room: Pick<Room, "agent">): boolean {
  return room.agent?.enabled === true
}

/** Who may run a turn in a room: a duck in its roster, or its own agent when that is on. */
export function runsIn(room: Pick<Room, "duckIds" | "agent">, duckId: string): boolean {
  return room.duckIds.includes(duckId) || (duckId === CHANNEL_AGENT_ID && hasChannelAgent(room))
}

/**
 * The channel agent as a duck spec, so it runs through the same turn as any duck. `ducks` are the
 * channel's members: it is told who they are, because choosing between them is its whole job.
 */
export function channelAgentSpec(
  room: Pick<Room, "name" | "description" | "agent">,
  ducks: readonly Pick<DuckSpec, "id" | "name" | "title" | "description">[],
): DuckSpec {
  const description = room.description?.trim() ?? ""
  const rules = room.agent?.rules ?? []
  return {
    id: CHANNEL_AGENT_ID,
    name: room.name,
    title: "channel",
    description: description === "" ? "Decides which duck a message goes to." : description,
    color: "#6b7a8f",
    origin: "installed",
    driver: CHANNEL_AGENT_DRIVER,
    instructions: [
      `You are the channel "${room.name}" itself. Your job is to see that each message reaches the right duck.`,
      ...(description === "" ? [] : [`What this channel is for: ${description}`]),
      ...(rules.length === 0 ? [] : ["The rules of this channel:", ...rules.map((rule) => `- ${rule}`)]),
      "The ducks in this channel:",
      ...ducks.map((duck) => `- ${duck.name} (id ${duck.id}, ${duck.title}): ${duck.description}`),
      "When a duck's subject covers the message, hand it off with `hand_off` and write nothing else.",
      "Answer yourself only for a greeting, a question about the channel, or a message no duck covers.",
    ].join("\n"),
    ...(room.agent?.model === undefined ? {} : { model: room.agent.model }),
    blind: false,
    skills: [],
    capabilities: [
      {
        id: CHANNEL_AGENT_CAPABILITY,
        config: {
          description,
          rules: [...rules],
          certainty: room.agent?.certainty ?? DEFAULT_CHANNEL_CERTAINTY,
        } satisfies ChannelAgentConfig,
      },
    ],
    caresAbout: [],
    routines: [],
    tabs: { names: {} },
    limits: DEFAULT_DUCK_LIMITS,
  }
}

/** Who a message is addressed to by how it opens. */
export interface LeadingAddress {
  /** The ducks named at the start, in the order written, once each. */
  duckIds: string[]
  /** The message opens with `@everyone`. */
  everyone: boolean
}

/**
 * The address a message opens with (§4): `@Loop Duck @quack what do you think?` names two ducks,
 * and `@everyone` names them all. Only names at the very start count, so a name inside a sentence
 * addresses nobody. A duck is named by its id or its name, whatever the case; a name may hold
 * spaces, so at each `@` the longest name that fits wins and `@loopy` does not name `loop`.
 */
export function leadingAddress(
  text: string,
  ducks: readonly Pick<DuckSpec, "id" | "name">[],
): LeadingAddress {
  const names = ducks
    .flatMap((duck) => [duck.id, duck.name].map((name) => ({ name: name.toLowerCase(), id: duck.id })))
    .sort((a, b) => b.name.length - a.name.length)
  const address: LeadingAddress = { duckIds: [], everyone: false }
  let rest = text.trimStart()
  while (rest.startsWith("@")) {
    const lower = rest.slice(1).toLowerCase()
    const ends = (name: string) => lower.startsWith(name) && !/[\w-]/.test(lower.charAt(name.length))
    const named = names.find((candidate) => ends(candidate.name))
    const length = named?.name.length ?? (ends("everyone") ? "everyone".length : undefined)
    if (length === undefined) break
    if (named === undefined) address.everyone = true
    else if (!address.duckIds.includes(named.id)) address.duckIds.push(named.id)
    rest = rest.slice(1 + length).replace(/^[\s,]+/, "")
  }
  return address
}
