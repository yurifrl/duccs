import { ChangeRecordSchema, type DuckDriver, type DuckInput, type DuckSpec, type MessagePart } from "@duck/contracts"

import { editBlock } from "./edit-card"

/**
 * The watcher duck (§4): a code duck, driven by this module and by no model. The
 * core hands it the change record as the instruction, and it answers with the
 * edit card that record draws — the same card a replay of the record draws (§8).
 */

export const WATCHER_DUCK_ID = "watcher"

/** The tab the watcher shows a room's watched files in (§4, §6). */
export const FILES_TAB_TYPE = "files"

export const watcherDriver: DuckDriver = {
  id: WATCHER_DUCK_ID,
  async run(input: DuckInput): Promise<MessagePart[]> {
    const record = parseRecord(input.instruction)
    if (record === undefined) {
      return [
        {
          type: "data-warning",
          data: {
            level: "warn",
            title: "No change record",
            text: "The watcher duck was woken without a readable change record, so it drew no card.",
          },
        },
      ]
    }
    return [editBlock(record)]
  },
}

/** The record from the instruction, or nothing when the instruction is not one. */
function parseRecord(instruction: string) {
  try {
    const parsed: unknown = JSON.parse(instruction)
    const record = ChangeRecordSchema.safeParse(parsed)
    return record.success ? record.data : undefined
  } catch {
    return undefined
  }
}

/**
 * The spec the core seeds for the watcher's room membership (§3). The core owns
 * duck documents, so this is data for that seed; the plugin registers the driver
 * above and nothing else about the duck.
 */
export const watcherDuck: DuckSpec = {
  id: WATCHER_DUCK_ID,
  name: "Watcher",
  title: "Files",
  description: "Notices a save in a watched file and posts the edit card for it, with no model call.",
  color: "#8a7a5c",
  origin: "system",
  driver: WATCHER_DUCK_ID,
  instructions:
    "Turn the change record you are given into its edit card. Post nothing else; you are a code duck " +
    "and you spend no tokens.",
  blind: true,
  // A save reaches the ducks that listen for others because this duck lets its cards wake them (§4).
  wakesDucks: true,
  skills: [],
  capabilities: [{ id: "files.watch", config: {} }],
  caresAbout: ["**/*"],
  routines: [],
  tabs: { names: { [FILES_TAB_TYPE]: "files" } },
  limits: {
    maxTurns: 1,
    duckCallDepth: 0,
    turnTimeoutMs: 30_000,
    budgetUsd: 0,
    compaction: { reserveTokens: 0, keepRecentTokens: 0 },
  },
}
