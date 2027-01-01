import {
  capabilityPrompt,
  type Capability,
  type DuckSpec,
  type MessagePart,
  type PromptSection,
  type PromptSectionSource,
  type RoomKind,
  SILENT_REPLY,
} from "@duck/contracts"

import type { SkillEntry } from "./skills"

/**
 * Prompt assembly (§3): the sections a duck's system text is built from, in the
 * design's order. The `prompt.build` hook adds sections after these, and the
 * session joins what the bus returns — nothing here reads the hook bus.
 */

/** The rules every duck runs on (§3 step 1, the product rules in docs/design.md). */
export const BASE_RULES = [
  "You are a rubber duck in a room with the person whose code this is.",
  "Your job is to help them think, not to think for them.",
  "Never hand over the answer to the problem they are working on and never write their code for them.",
  "Nudge: ask the question that unblocks the next step, point at the evidence, name the tradeoff they have not seen.",
  "Explain with rendered material — blocks, diagrams, canvases, examples — rather than long prose.",
  "Break a hard problem into smaller pieces and let them carry each piece.",
  "Say what you are unsure about instead of filling the gap with a guess.",
].join(" ")

/** How a duck decides whether a message is its to answer, by the kind of room: the one home of that rule (§4). */
export const REPLY_RULES: Record<RoomKind, string> = {
  channel: [
    "Every duck in the channel reads every message the person sends, and each decides for itself whether to reply.",
    "Decide from your instructions, your memories and your skills.",
    "Reply when the message names you or is clearly meant for you.",
    "Reply too when you have something useful to add that nobody has said; do not repeat another duck.",
    `Otherwise stay silent: answer with exactly ${SILENT_REPLY} and nothing else, and no message is posted for you.`,
    "Reading a message is not a task: start work only when someone asks you to.",
  ].join(" "),
  direct: [
    "This is a direct message with the person, and you are the only duck here.",
    "Every message is meant for you, so answer every one.",
    "Reading a message is not a task: start work only when the person asks you to.",
  ].join(" "),
}

/** The parts a turn posts: what it wrote, without the reply that only says it stays silent. */
export function spokenParts(parts: readonly MessagePart[]): MessagePart[] {
  return parts.filter((part) => !(part.type === "text" && "text" in part && part.text.trim() === SILENT_REPLY))
}

export interface PromptInput {
  spec: DuckSpec
  /** The kind of room the duck answers in, which picks its reply rules (§4). */
  kind: RoomKind
  /** What the duck remembers, outside the conversation (§3). */
  memories: readonly string[]
  /** The registered capabilities the spec grants, with each grant's own config (§3). */
  capabilities: readonly { capability: Capability; config: unknown }[]
  /** The attached skills that are installed, so an index line has a folder (§3, §7). */
  skills: readonly SkillEntry[]
}

/**
 * A section built here carries where it came from, so `prompt.resolve` can show
 * a person which capability, skill or hook wrote each line of the system text (§8).
 */
export type BuiltSection = PromptSection & { source: PromptSectionSource; sourceId?: string }
/** One section, in the order the design assembles them (§3). */
export function buildSections(input: PromptInput): BuiltSection[] {
  const { spec } = input
  const sections: BuiltSection[] = [
    {
      id: "base",
      order: 10,
      text: `${BASE_RULES}\n\n${REPLY_RULES[input.kind]}\n\nYou are ${spec.name}: ${spec.title}.`,
      source: "base",
    },
  ]

  if (spec.instructions.trim() !== "") {
    sections.push({ id: "instructions", order: 20, text: spec.instructions, source: "instructions" })
  }
  if (spec.replyStyle !== undefined && spec.replyStyle.trim() !== "") {
    sections.push({ id: "reply-style", order: 30, text: spec.replyStyle, source: "reply-style" })
  }
  if (input.memories.length > 0) {
    sections.push({
      id: "memories",
      order: 40,
      text: [
        "What you remember about this project:",
        ...input.memories.map((memory) => `- ${memory}`),
      ].join("\n"),
      source: "memories",
    })
  }
  const skills = input.skills ?? []
  if (skills.length > 0) {
    sections.push({
      id: "skills",
      order: 50,
      text: [
        "The skills you may read with `read_file`, one folder each:",
        ...skills.map((skill) =>
          skill.description === ""
            ? `- /skills/${skill.name}`
            : `- /skills/${skill.name} — ${skill.description}`,
        ),
      ].join("\n"),
      source: "skills",
    })
  }

  input.capabilities.forEach((grant, index) => {
    sections.push({
      id: `capability:${grant.capability.id}`,
      order: 60 + index,
      text: capabilityPrompt(grant.capability, grant.config),
      source: "capability",
      sourceId: grant.capability.id,
    })
  })

  return sections
}

/** The system text a section list becomes. */
export function joinSections(sections: readonly PromptSection[]): string {
  return [...sections]
    .sort((a, b) => a.order - b.order)
    .map((section) => section.text)
    .join("\n\n")
}
