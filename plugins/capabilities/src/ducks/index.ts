import type { Capability } from "@duck/contracts"
import { z } from "zod"

import { askDuck } from "./ask-duck"
import { listDucks } from "./list-ducks"

/** The `ducks` capability: read the roster, call one duck, and obey the chain limits (§4). */
export const ducksCapability: Capability = {
  id: "ducks",
  description: "Read the roster and call another duck, inside the chain limits.",
  configSchema: z.object({}),
  tools: [listDucks, askDuck],
  promptSection: [
    "`list_ducks` reads the room's roster and `ask_duck` asks one of them, in a conversation of",
    "its own, and waits for the answer. Call the duck whose subject this is, with the question",
    "you would ask a colleague, and do not call yourself or a duck already in this chain.",
  ].join("\n"),
  replay: "recorded",
}
