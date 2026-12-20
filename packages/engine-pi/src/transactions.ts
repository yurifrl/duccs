import type { JsonValue } from "@earendil-works/chord/json"
import type { ConversationId, EntryRecord, Tx } from "@earendil-works/pi-durable"
import type { CommitUnit, EngineEntry } from "@duck/contracts"

import { asJson, retireDocuments, writeDocuments } from "./documents"

/** The entry kind the engine stores for a result no parked call was waiting on (§5). */
const TOOL_RESULT_ENTRY = "duck.tool-result"

/** The entry kind the engine stores for a message the core recorded in a duck's history (§5). */
const MESSAGE_ENTRY = "duck.message"

/**
 * One core commit as one engine transaction (§5, §12): the submission admitted with it, the documents it writes and the
 * transcript record it leaves. Admission goes first because the engine refuses it after the commit's first table write,
 * which is what makes a turn and its intent land together or not at all.
 *
 * `entry` is the core's record, or `undefined` when its result went to the call that was waiting for it: the engine
 * writes that call's own message when the tool returns, so a second copy here would put the result in front of the model
 * twice.
 */
export async function applyUnit(
  tx: Tx,
  conversationId: ConversationId,
  unit: CommitUnit,
  entry: EngineEntry | undefined,
  admitted: (() => Promise<unknown>) | undefined,
): Promise<void> {
  if (admitted !== undefined) await admitted()
  if (unit.documents !== undefined) await writeDocuments(tx, unit.documents)
  if (unit.retires !== undefined) await retireDocuments(tx, unit.retires)
  if (entry !== undefined) await appendEntry(tx, conversationId, entry)
}

/**
 * A core entry in the transcript (§5). Both kinds stay application-facing: the model already reads its own turn from the
 * entries the engine wrote, so a second model message here would put the same words in front of it twice.
 */
async function appendEntry(
  tx: Tx,
  conversationId: ConversationId,
  entry: EngineEntry,
): Promise<EntryRecord> {
  if (entry.kind === "tool-result") {
    return tx.appendEntry(conversationId, {
      kind: TOOL_RESULT_ENTRY,
      data: {
        callId: entry.callId ?? null,
        content: entry.content,
        part: entry.part === undefined ? null : json(entry.part),
      },
    })
  }
  return tx.appendEntry(conversationId, {
    kind: MESSAGE_ENTRY,
    data: { content: entry.content, part: entry.part === undefined ? null : json(entry.part) },
  })
}

/** A part kept as the caller's opaque JSON (§12). */
function json(value: unknown): JsonValue {
  return asJson(value)
}
