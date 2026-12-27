// The channel agent's phase 2 as one Jev call: one yes/no question per duck, built from the
// duck definition files, plus one question for "the channel should answer this itself".
// A spike for the plan in ../2026-12-27_channel-agent-mailbox-scheduler.md, not app code.
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const DUCKS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../plugins/market/definitions/ducks")
const ENDPOINT = "https://openrouter.ai/api/v1/decisions"
const MODEL = "typesafe/jev-1.13"

/** One top-level `key: value` of a definition file; enough for id, name, title and description. */
function field(text, key) {
  const found = text.match(new RegExp(`^${key}:\\s*(.*)$`, "m"))
  return found ? found[1].trim().replace(/^"(.*)"$/, "$1") : ""
}

function ducks() {
  return readdirSync(DUCKS_DIR)
    .filter((name) => name.endsWith(".yaml"))
    .map((name) => readFileSync(join(DUCKS_DIR, name), "utf8"))
    .map((text) => ({
      id: field(text, "id"),
      name: field(text, "name"),
      title: field(text, "title"),
      description: field(text, "description"),
    }))
}

export function request(message, { channel = "", rules = "", history = "" } = {}) {
  const questions = Object.fromEntries(
    ducks().map((duck) => [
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
  questions.channel = {
    type: "noul",
    instructions: "Does the newest message need a full answer from the channel itself?",
    criteria: {
      true: "It is a greeting, a question about the channel, unclear, or no duck covers it.",
      false: "One or more ducks clearly cover it.",
    },
  }
  return { model: MODEL, state: { channel, rules, history, message }, questions }
}

export default class JevRouter {
  constructor(options = {}) {
    this.certainty = options.config?.certainty ?? 0.6
  }

  id() {
    return "jev-router"
  }

  async callApi(prompt, context) {
    const body = request(prompt, context?.vars)
    const started = Date.now()
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      },
      body: JSON.stringify(body),
    })
    const ms = Date.now() - started
    const reply = await response.json()
    if (!response.ok || reply.error) return { error: `${response.status} ${JSON.stringify(reply.error ?? reply)}` }

    const scores = Object.fromEntries(
      Object.entries(reply.answers ?? {}).map(([id, answer]) => [id, answer.noul]),
    )
    const { channel, ...perDuck } = scores
    const picked = Object.keys(perDuck).filter((id) => perDuck[id] >= this.certainty).sort()
    return {
      output: {
        picked,
        // Phase 3: Jev says the channel should answer, or it picked nobody.
        fullAnswer: channel >= this.certainty || picked.length === 0,
        scores,
        ms,
      },
      tokenUsage: reply.usage
        ? { prompt: reply.usage.input_tokens, completion: reply.usage.output_tokens, total: reply.usage.input_tokens + reply.usage.output_tokens }
        : undefined,
      cost: reply.usage?.cost,
      metadata: { request: body, raw: reply },
    }
  }
}
