import type { Tool } from "@duck/contracts"
import { explainWriteParameters, writeMarkdownTab } from "./tab"

export { explainWriteParameters }

export const explainWrite: Tool = {
  name: "explain_write",
  description: "Create a markdown page with title and text. To replace its text, send its tabId and the full text.",
  parameters: explainWriteParameters,
  afterCrash: "rerun",
  async execute(args, ctx) {
    return writeMarkdownTab(ctx, explainWriteParameters.parse(args))
  },
}
