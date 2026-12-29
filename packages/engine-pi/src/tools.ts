import type { JsonValue } from "@earendil-works/chord/json"
import { defineSignal } from "@earendil-works/pi-durable"
import type { TaskRecord, ToolRegistration } from "@earendil-works/pi-durable"
import { bool, obj, opt, str, unknown as anyValue } from "@earendil-works/pi-schema"
import { bounded, MAX_TOOL_OUTPUT_BYTES, type ToolSpec } from "@duck/contracts"
import { z } from "zod"

/** Room above the output limit for the line a tool that cut its own output ended it with. */
const NOTICE_BYTES = 1024

/**
 * The one signal a parked call waits on (§5): the core delivers the tool's result through `Engine.signal`, and the call
 * runs again with the answer in hand. Its name is part of the durable record, so it must stay stable across versions.
 */
export const Answer = defineSignal({
  name: "duck.answer",
  version: 1,
  schema: obj({ output: str(), part: opt(anyValue()), isError: opt(bool()) }),
})

/**
 * The answer a parked call accepts, checked before delivery so a malformed one never reaches the engine (§5). It mirrors
 * the durable signal's schema above, which is the second check on the way in.
 */
export const AnswerValueSchema = z
  .object({ output: z.string(), part: z.unknown().optional(), isError: z.boolean().optional() })
  .strict()

/** What the core answers a parked call with (§5). */
export type AnswerValue = z.infer<typeof AnswerValueSchema>

/** What a parked call holds while it has no process (§5). */
export type ParkCheckpoint = {
  readonly wait: string
  readonly callId: string
  readonly name: string
  readonly args: JsonValue
  /** The tool's crash rule, kept with the park so the core reads it after a restart (§5). */
  readonly afterCrash: "rerun" | "interrupt"
}

/**
 * One tool as the model sees it and as the engine parks it (§5). The engine never runs core code: the call executes once,
 * parks on its own wait key, and the core — which holds the room, the duck and the plugin services — executes it and
 * answers through `Engine.signal`.
 */
export function registerTool(spec: ToolSpec): ToolRegistration {
  const afterCrash = spec.afterCrash
  const schema = z.toJSONSchema(spec.parameters, { io: "input", unrepresentable: "any" }) as Record<
    string,
    unknown
  >
  delete schema.$schema
  return {
    name: spec.name,
    description: spec.description,
    parameters: schema,
    // The engine cuts at whole lines only, so a long one-line result would vanish (§5). The cut is
    // made below instead, by bytes, and the engine's own is put out of reach.
    outputLimits: { maxBytes: Number.MAX_SAFE_INTEGER, maxLines: Number.MAX_SAFE_INTEGER },
    // A call cut off mid-run reruns only when the tool said it may; a parked one is restored, never replayed (§5).
    replay: afterCrash === "rerun" ? "safe" : "unsafe",
    execute: async (args, api, context) => {
      const parked = api.checkpoint as unknown as ParkCheckpoint | undefined
      const wait = parked?.wait ?? `wait-${crypto.randomUUID()}`
      const answer = await api.readSignal(Answer, wait, context)
      if (answer?.kind === "value") {
        const value = answer.value
        return {
          output: [{ type: "text", text: bounded(value.output, MAX_TOOL_OUTPUT_BYTES + NOTICE_BYTES) }],
          // The part is the caller's opaque JSON, so it crosses into the entry's details as it came (§5).
          details:
            value.part === undefined ? undefined : ({ part: value.part } as unknown as JsonValue),
          isError: value.isError ?? false,
        }
      }
      return {
        kind: "sleep",
        checkpoint: {
          wait,
          callId: api.callId,
          name: spec.name,
          args,
          afterCrash,
        } as unknown as JsonValue,
        signals: [Answer.key(wait)],
      }
    },
  }
}

/** The `pi.tool` phase a waiting call keeps: the park's own checkpoint sits inside it (§5, §12). */
type ParkedPhase = { readonly checkpoint?: Partial<ParkCheckpoint> | undefined }

/** The checkpoint of a call parked on a signal, or `undefined` for a task that is not one (§5, §12). */
export function parkOf(task: TaskRecord<JsonValue, JsonValue, JsonValue>): ParkCheckpoint | undefined {
  const state = task.state
  if (state.status !== "sleeping") return undefined
  const parked = (state.checkpoint as unknown as ParkedPhase | undefined)?.checkpoint
  if (parked?.wait === undefined || parked.callId === undefined || parked.name === undefined) {
    return undefined
  }
  return {
    wait: parked.wait,
    callId: parked.callId,
    name: parked.name,
    args: parked.args ?? null,
    afterCrash: parked.afterCrash === "rerun" ? "rerun" : "interrupt",
  }
}
