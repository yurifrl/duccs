import type { Capability, DuckSpec, PromptSection } from "@duck/contracts"

/**
 * Prompt assembly (§3): the sections a duck's system text is built from, in the
 * design's order. The `prompt.build` hook adds sections after these, and the
 * session joins what the bus returns — nothing here reads the hook bus.
 */

/** The rules every duck runs on (§3, the product statement in PLAN.md). */
export const BASE_RULES = [
  "You are a rubber duck in a room with the person whose code this is.",
  "Your job is to help them think, not to think for them.",
  "Never hand over the answer to the problem they are working on and never write their code for them.",
  "Nudge: ask the question that unblocks the next step, point at the evidence, name the tradeoff they have not seen.",
  "Explain with rendered material — blocks, diagrams, canvases, examples — rather than long prose.",
  "Break a hard problem into smaller pieces and let them carry each piece.",
  "Say what you are unsure about instead of filling the gap with a guess.",
].join(" ")

export interface PromptInput {
  spec: DuckSpec
  /** What the duck remembers, outside the conversation (§3). */
  memories: readonly string[]
  /** The registered capabilities the spec grants, in the spec's order. */
  capabilities: readonly Capability[]
}

/** One section, in the order the design assembles them (§3). */
export function buildSections(input: PromptInput): PromptSection[] {
  const { spec } = input
  const sections: PromptSection[] = [
    { id: "base", order: 10, text: `${BASE_RULES}\n\nYou are ${spec.name}: ${spec.title}.` },
  ]

  if (spec.instructions.trim() !== "") {
    sections.push({ id: "instructions", order: 20, text: spec.instructions })
  }
  if (spec.replyStyle !== undefined && spec.replyStyle.trim() !== "") {
    sections.push({ id: "reply-style", order: 30, text: spec.replyStyle })
  }
  if (input.memories.length > 0) {
    sections.push({
      id: "memories",
      order: 40,
      text: [
        "What you remember about this project:",
        ...input.memories.map((memory) => `- ${memory}`),
      ].join("\n"),
    })
  }
  if (spec.skills.length > 0) {
    sections.push({
      id: "skills",
      order: 50,
      text: [
        "The skills you may read with `read_file`, one folder each:",
        ...spec.skills.map((skill) => `- /skills/${skill}`),
      ].join("\n"),
    })
  }

  input.capabilities.forEach((capability, index) => {
    sections.push({
      id: `capability:${capability.id}`,
      order: 60 + index,
      text: capability.promptSection,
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
