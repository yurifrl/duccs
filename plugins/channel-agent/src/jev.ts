import type { ChannelAgentConfig, DuckSpec } from "@duck/contracts"

/**
 * The channel agent's quick check (§4): one request to Jev, a model that answers typed questions
 * with a probability instead of prose. One yes/no question per duck, built from the duck's own
 * description, and one more for "the channel should answer this itself". This file is the one home
 * of that request; the driver decides what to do with the answer, and the eval runs the same code.
 */

export const JEV_ENDPOINT = "https://openrouter.ai/api/v1/decisions"
export const JEV_MODEL = "typesafe/jev-1.13"
/** The provider whose key the request is sent with. */
export const JEV_PROVIDER = "openrouter"
/** The question that asks whether the channel itself should answer; no duck's id may be it. */
export const CHANNEL_QUESTION = "channel"

type Duck = Pick<DuckSpec, "id" | "name" | "title" | "description">

/** What the check is told about one message. */
export interface CheckInput {
  message: string
  /** The channel's recent lines, so a follow-up is read with what it follows. */
  history: string
  config: Pick<ChannelAgentConfig, "description" | "rules">
  ducks: readonly Duck[]
}

/** The request body Jev is sent. */
export function checkRequest({ message, history, config, ducks }: CheckInput) {
  const questions: Record<string, object> = Object.fromEntries(
    ducks.map((duck) => [
      duck.id,
      {
        type: "noul",
        instructions: `Should ${duck.name} (${duck.title}) answer the newest message?`,
        criteria: {
          true: `The message is about what this duck does: ${duck.description}`,
          false: "The message is about something else, or another duck clearly fits it better.",
        },
      },
    ]),
  )
  questions[CHANNEL_QUESTION] = {
    type: "noul",
    instructions: "Does the newest message need an answer from the channel itself, not from a duck?",
    criteria: {
      true: "It is a greeting, a question about the channel or its ducks, unclear, or no duck covers it.",
      false: "One or more ducks clearly cover it.",
    },
  }
  return {
    model: JEV_MODEL,
    state: { channel: config.description, rules: config.rules, history, message },
    questions,
  }
}

/** How sure Jev is of "yes", from 0 to 1, per question. */
export type Scores = Record<string, number>

/** What the scores decide (§4). */
export type Decision =
  /** These ducks answer. */
  | { kind: "ducks"; duckIds: string[] }
  /** The channel answers with its model: Jev said so, or no duck was sure enough. */
  | { kind: "channel" }

/**
 * A duck answers when its score reaches the channel's certainty. The channel answers itself when
 * no duck does, or when "the channel should answer" is both sure enough and surer than every duck:
 * that question scores high on most messages, so it only wins when it beats them.
 */
export function decide(scores: Scores, ducks: readonly Duck[], certainty: number): Decision {
  const picked = ducks.filter((duck) => (scores[duck.id] ?? 0) >= certainty)
  const best = Math.max(0, ...picked.map((duck) => scores[duck.id] ?? 0))
  const channel = scores[CHANNEL_QUESTION] ?? 0
  if (picked.length === 0 || (channel >= certainty && channel > best)) return { kind: "channel" }
  return { kind: "ducks", duckIds: picked.map((duck) => duck.id) }
}

/** Asks Jev. Rejects when it cannot answer, so the caller decides what a failure means. */
export async function check(
  input: CheckInput,
  options: { key: string; fetch?: typeof fetch; signal?: AbortSignal },
): Promise<Scores> {
  const response = await (options.fetch ?? fetch)(JEV_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${options.key}` },
    body: JSON.stringify(checkRequest(input)),
    ...(options.signal ? { signal: options.signal } : {}),
  })
  const reply = (await response.json()) as {
    answers?: Record<string, { noul?: number }>
    error?: { message?: string }
  }
  if (!response.ok || reply.error || !reply.answers) {
    throw new Error(`Jev could not answer (${response.status}): ${reply.error?.message ?? "no answers"}`)
  }
  return Object.fromEntries(
    Object.entries(reply.answers).flatMap(([id, answer]) =>
      typeof answer.noul === "number" ? [[id, answer.noul]] : []),
  )
}
