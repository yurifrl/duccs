import { z } from "zod"

import { CODING_LIMITS, MAX_TOOL_OUTPUT_BYTES } from "./limits"
import { LogEpochSchema, ReviewAnchorSchema } from "./message"
import type { OperationDefinition } from "./operation"
import { ReviewInputSchema, ReviewStateSchema } from "./review"

export const CODING_ID = "coding"
export const CODING_VERSION = 1

const id = z.string().min(1).max(1024)
const uint = z.number().int().nonnegative()
const text = z.string().max(MAX_TOOL_OUTPUT_BYTES)
const { path, revision, fileId, inputId, from, to } = ReviewAnchorSchema.shape
export const SourceRangeSchema = z.strictObject({ from, to }).refine((range) => range.to > range.from)
export type SourceRange = z.infer<typeof SourceRangeSchema>
export const CodingLanguageSchema = z.enum(["cpp", "c", "rust", "zig"])
export type CodingLanguage = z.infer<typeof CodingLanguageSchema>
export const CodingTargetSchema = z.strictObject({
  language: CodingLanguageSchema, entry: path, platform: z.literal("wasm32-wasi"),
})
export type CodingTarget = z.infer<typeof CodingTargetSchema>
const memoryRange = z.strictObject({
  offset: uint.max(CODING_LIMITS.guestMemoryBytes - 1),
  count: z.number().int().positive().max(CODING_LIMITS.memoryBytes),
})
export const CodingEvidenceSchema = z.strictObject({
  inputId, fileId, path, revision, range: SourceRangeSchema,
  buildId: id.optional(), runId: id.optional(), stop: id.optional(), reportId: id.optional(),
  runMemory: memoryRange.optional(),
})
export type CodingEvidence = z.infer<typeof CodingEvidenceSchema>

const position = z.strictObject({ line: uint, character: uint })
export const CodingLocationSchema = z.strictObject({ path, start: position, end: position })
export const CodingDiagnosticSchema = z.strictObject({
  location: CodingLocationSchema.optional(), message: text, code: id.optional(),
  severity: z.enum(["error", "warning", "note"]),
})
export type CodingDiagnostic = z.infer<typeof CodingDiagnosticSchema>
const empty = z.strictObject({})
const page = z.strictObject({ offset: uint.optional(), count: z.number().int().positive().max(100).optional() })
const locations = z.strictObject({ locations: z.array(CodingLocationSchema).max(100) })
const diagnostics = z.strictObject({ diagnostics: z.array(CodingDiagnosticSchema).max(100) })
const variable = z.strictObject({
  name: id, value: text, type: id.optional(), variablesReference: uint.optional(), memoryReference: id.optional(),
})
const variables = z.strictObject({ variables: z.array(variable).max(100) })
const stack = z.strictObject({
  frames: z.array(z.strictObject({ id: uint, name: id, line: uint, path: path.optional() })).max(100),
})

/** A named, read-only query is the only request a duck can make of a browser tool. */
export const codingReads = {
  context: { grant: "coding.context", args: empty, result: z.strictObject({ text, range: SourceRangeSchema }) },
  hover: { grant: "coding.language", args: empty, result: z.strictObject({ description: text }) },
  definition: { grant: "coding.language", args: empty, result: locations },
  references: { grant: "coding.language", args: page, result: locations },
  diagnostics: { grant: "coding.language", args: page, result: diagnostics },
  buildDiagnostics: { grant: "coding.build", args: page, result: diagnostics },
  output: { grant: "coding.build", args: empty, result: z.strictObject({ stdout: text, stderr: text, exitCode: z.number().int().nullable() }) },
  trap: { grant: "coding.build", args: empty, result: stack },
  stack: { grant: "coding.debug", args: page, result: stack },
  variables: { grant: "coding.debug", args: page.extend({ frameId: uint.optional() }), result: variables },
  children: { grant: "coding.debug", args: page.extend({ variablesReference: z.number().int().positive() }), result: variables },
  memory: {
    grant: "coding.memory",
    args: memoryRange.extend({ memoryReference: id }),
    result: z.strictObject({ bytes: z.array(uint.max(255).nullable()).max(CODING_LIMITS.memoryBytes) }),
  },
  heap: {
    grant: "coding.heap", args: page.extend({ metric: id }),
    result: z.strictObject({
      metric: id, unit: id, total: z.number(), coverage: id, provenance: id,
      stacks: z.array(z.strictObject({ frames: z.array(id).max(256), value: z.number() })).max(100),
    }),
  },
} as const
export type CodingRead = keyof typeof codingReads
export const codingReadNames = Object.keys(codingReads) as CodingRead[]
export const CodingReadSchema = z.enum(codingReadNames)
export const CodingActionSchema = z.union([CodingReadSchema, z.literal("review")])
export type CodingAction = z.infer<typeof CodingActionSchema>
export const codingActions: CodingAction[] = [...codingReadNames, "review"]
export const codingGrant = (action: CodingAction) => action === "review" ? "coding.review" : codingReads[action].grant
export const codingTool = (action: CodingAction) => "coding_" + action

export const CodingFailureSchema = z.enum([
  "upgrade_required", "forbidden", "invalid", "too_large", "busy", "conflict",
  "stale", "expired", "unavailable", "cancelled", "timeout",
])
export type CodingFailure = z.infer<typeof CodingFailureSchema>
const actions = z.array(CodingActionSchema).max(codingActions.length)
const recipients = z.array(id).min(1).max(128)
const attachment = z.strictObject({ attachmentId: id })
const request = attachment.extend({ requestId: id, expected: CodingEvidenceSchema })
export const CodingRequestSchema = request.extend({
  version: z.literal(CODING_VERSION), ticket: id, turnId: id, action: CodingReadSchema, args: z.unknown(), deadline: uint,
})
export type CodingRequest = z.infer<typeof CodingRequestSchema>
export const CodingAnswerSchema = request.extend({
  result: z.discriminatedUnion("ok", [
    z.strictObject({ ok: z.literal(true), payload: z.unknown() }),
    z.strictObject({ ok: z.literal(false), error: z.strictObject({ code: CodingFailureSchema, message: z.string().max(256) }) }),
  ]),
})
export type CodingAnswer = z.infer<typeof CodingAnswerSchema>
export const CodingConnectSchema = z.strictObject({
  version: uint, roomId: id, workspaceId: id, target: CodingTargetSchema, actions,
})
export type CodingConnect = z.infer<typeof CodingConnectSchema>
export const CodingCaptureSchema = CodingEvidenceSchema.extend({
  attachmentId: id, recipients, bytes: uint.max(CODING_LIMITS.projectBytes), anchor: ReviewAnchorSchema.optional(),
})
export type CodingCapture = z.infer<typeof CodingCaptureSchema>
const ticket = z.strictObject({ ticket: id, contextId: id, claimBy: uint, expiresAt: uint, recipients })
export type CodingTicket = z.infer<typeof ticket>
const kind = z.enum(["diagnostic", "trap"])
export const CodingChangeSchema = attachment.extend({
  eventId: id, inputId, runId: id.optional(), kind, diagnosticId: id, generation: uint,
  cause: z.enum(["edit", "run", "duck", "recovered", "cancelled"]),
  evidence: CodingEvidenceSchema.optional(),
})
export type CodingChange = z.infer<typeof CodingChangeSchema>
const optIn = attachment.extend({ duckId: id, kind, enabled: z.boolean(), generation: uint })
export type CodingConsent = z.infer<typeof optIn>
const worker = z.enum(["language", "build", "run", "debug", "report"])
export type CodingWorker = z.infer<typeof worker>

function operation<I, O>(
  description: string, input: z.ZodType<I>, output: z.ZodType<O>, execution: OperationDefinition["execution"] = "parallel",
): OperationDefinition<I, O> {
  return { description, input, output, execution, expose: ["web"], effect: "interactive", browserOnly: true }
}

export const codingOperations = {
  "coding.connect": operation("Attach this window to one linked workspace", CodingConnectSchema,
    attachment.extend({ actions, limits: z.record(z.string(), uint), logEpoch: LogEpochSchema })),
  "coding.detach": operation("Release this window's project", attachment, z.null(), "control"),
  "coding.capture": operation("Reserve one private selection", CodingCaptureSchema, ticket),
  "coding.release": operation("Release an unclaimed selection", attachment.extend({ contextId: id }), z.null(), "control"),
  "coding.answer": operation("Answer a private read", CodingAnswerSchema, z.null(), "control"),
  "coding.cancel": operation("Cancel a private read", z.strictObject({ requestId: id }), z.null(), "control"),
  "coding.review": operation("Publish a review action", attachment.extend({ input: ReviewInputSchema }), ReviewStateSchema),
  "coding.consent": operation("Opt a duck into a failure type", optIn, z.null()),
  "coding.changed": operation("Report a new or recovered failure", CodingChangeSchema, z.strictObject({ accepted: z.boolean(), suppressed: uint.optional() })),
  "coding.lease": operation("Reserve worker capacity", attachment.extend({ worker }), z.strictObject({ leaseId: id })),
  "coding.releaseWorker": operation("Return worker capacity", z.strictObject({ leaseId: id }), z.null(), "control"),
}
export type CodingOperation = keyof typeof codingOperations
export type CodingInput<K extends CodingOperation> = z.infer<(typeof codingOperations)[K]["input"]>
export type CodingResult<K extends CodingOperation> = z.infer<(typeof codingOperations)[K]["output"]>
