// The channel agent's quick check as a promptfoo provider: the same request and the same decision
// the plugin's driver makes, so a change to the questions' wording is tried here before it ships.
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { check, decide } from "../src/jev"

const DUCKS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../market/definitions/ducks")

/** One top-level `key: value` of a duck definition file. */
function field(text: string, key: string): string {
  const found = text.match(new RegExp(`^${key}:\\s*(.*)$`, "m"))
  return found?.[1]?.trim().replace(/^"(.*)"$/, "$1") ?? ""
}

/** The ducks the app ships, as their own definition files describe them. */
const ducks = readdirSync(DUCKS_DIR)
  .filter((name) => name.endsWith(".yaml"))
  .map((name) => readFileSync(join(DUCKS_DIR, name), "utf8"))
  .map((text) => ({ id: field(text, "id"), name: field(text, "name"), title: field(text, "title"), description: field(text, "description") }))

export default class JevRouter {
  certainty: number

  constructor(options: { config?: { certainty?: number } } = {}) {
    this.certainty = options.config?.certainty ?? 0.6
  }

  id(): string {
    return "jev-router"
  }

  async callApi(prompt: string, context?: { vars?: { channel?: string; rules?: string; history?: string } }) {
    const vars = context?.vars ?? {}
    const started = Date.now()
    try {
      const scores = await check(
        {
          message: prompt,
          history: vars.history ?? "",
          config: { description: vars.channel ?? "", rules: vars.rules ? [vars.rules] : [] },
          ducks,
        },
        { key: process.env.OPENROUTER_API_KEY ?? "" },
      )
      const decision = decide(scores, ducks, this.certainty)
      return {
        output: {
          picked: decision.kind === "ducks" ? [...decision.duckIds].sort() : [],
          fullAnswer: decision.kind === "channel",
          scores,
          ms: Date.now() - started,
        },
      }
    } catch (error) {
      return { error: String(error) }
    }
  }
}
