import {
  type AccessPort, type BrowserSender, type Capability, type CodingInput, type CodingOperation,
  type MessageContextPort, type TurnPort,
  type CodingRead, type CodingResult, codingActions, codingGrant, codingOperations, codingReads,
  codingTool, CommandError, type CoreServices, type OperationDefinition, type PluginRegistrations, type Tool,
  YOU_AUTHOR,
} from "@duck/contracts"

import { checkFile, createAttachments } from "./attachments"
import { createContexts } from "./context"
import { createWorkerPool } from "./leases"
import { panelOwners } from "./panels"
import { createRequests } from "./requests"
import { reviewTool } from "./review"
import { CodingConfigSchema, ContextConfigSchema } from "./settings"
import { createSuggestions } from "./suggestions"

const descriptions: Record<ReturnType<typeof codingGrant>, string> = {
  "coding.context": "Read the selection you attach to a question.",
  "coding.language": "Inspect symbols and diagnostics for a shared selection.",
  "coding.build": "Read diagnostics, output and traps from a shared build.",
  "coding.review": "Publish room comments attached to a shared selection.",
  "coding.debug": "Read stack frames and variables at a shared stop.",
  "coding.memory": "Read up to 256 bytes at a shared memory reference.",
  "coding.heap": "Read measured allocation stacks from a shared report.",
}

function contributions(contexts?: ReturnType<typeof createContexts>): Capability[] {
  function readTool(action: CodingRead, read: ReturnType<typeof createContexts>["read"]): Tool {
    return {
      name: codingTool(action), description: descriptions[codingGrant(action)],
      parameters: codingReads[action].args, afterCrash: "interrupt", protected: true,
      async execute(args, ctx) {
        return { output: JSON.stringify(await read(ctx, action, args)) }
      },
    }
  }

  const grants = new Set(codingActions.map(codingGrant))
  return [...grants].flatMap<Capability>((id) => {
    const context = id === "coding.context"
    const panels = Object.entries(panelOwners).flatMap(([key, panel], order) =>
      panel.owner === id ? [{ id: key, title: panel.title, view: key, order }] : [])
    const studio = { id, panels, ...(context && { editorExtensions: ["studio"] }) }
    if (!contexts) {
      // Browser panels use the same owner keys without offering any duck tools or grants.
      if (!context && !panels.length) return []
      return {
        ...studio, description: context ? "Browser editor" : panels.map((panel) => panel.title).join(" and "),
        configSchema: CodingConfigSchema.pick({}), tools: [], promptSection: "", replay: "refused",
      }
    }
    const actions = codingActions.filter((action) => codingGrant(action) === id)
    return {
      ...studio, description: descriptions[id], actions,
      configSchema: context ? ContextConfigSchema : CodingConfigSchema,
      ...(context && { settingsEditor: "context" }),
      groups: [{ id: "access", title: "Sharing", fields: context ? ["enabled", "maxCharacters"] : ["enabled"] }],
      tools: actions.map((action) => action === "review" ? reviewTool(contexts.review) : readTool(action, contexts.read)),
      promptSection: descriptions[id] + " Only use the named tools for the current private question. Keep private evidence out of public replies.",
      replay: "refused",
    }
  })
}

function createSharing(access: AccessPort, messageContext: MessageContextPort, turns: TurnPort) {
  const requests = createRequests()
  const contexts = createContexts(access, messageContext, requests)
  const suggestions = createSuggestions(access, turns, contexts.failure)
  messageContext.register({ reserve: contexts.reserve })
  return { requests, contexts, suggestions }
}

/** Attachment and worker lifetimes are independent of the optional private message channel. */
export function createCodingHost(access: AccessPort, messageContext: MessageContextPort, turns?: TurnPort) {
  const sharing = turns && createSharing(access, messageContext, turns)
  const workers = createWorkerPool()
  const attachments = createAttachments(access, messageContext, (id) => {
    workers.detach(id)
    sharing?.contexts.detach(id)
    sharing?.suggestions.detach(id)
  })
  access.subscribe((change) => {
    if (change.roomId && change.logEpoch !== undefined) attachments.clear(change.roomId, change.logEpoch)
    sharing?.contexts.revoke(change)
    sharing?.suggestions.revoke(change)
  })
  return { workers, attachments, sharing }
}

type Services = Pick<CoreServices, "access" | "messageContext" | "commands" | "turns" | "paths" | "reviews">

export default function register(services: Services): PluginRegistrations {
  const { access, messageContext, reviews, commands, paths } = services
  if (!access || !messageContext) throw new Error("Coding needs a host with workspace access.")
  if (paths && !reviews) throw new Error("Local coding needs review support.")
  const { workers, attachments, sharing } = createCodingHost(access, messageContext, paths && services.turns)

  function define<K extends CodingOperation>(name: K, run: (
    sender: BrowserSender, input: CodingInput<K>, signal: AbortSignal,
  ) => CodingResult<K> | Promise<CodingResult<K>>) {
    const operation = codingOperations[name] as OperationDefinition<CodingInput<K>, CodingResult<K>>
    commands.define(name, operation, (input, ctx) => {
      if (!ctx.sender || ctx.surface !== "web" || ctx.sender.signal.aborted) {
        throw new CommandError("forbidden", "Open the project in the app.")
      }
      return run(ctx.sender, input, ctx.signal ?? ctx.sender.signal)
    })
  }

  define("coding.connect", (sender, input) =>
    attachments.connect(sender, sharing ? input : { ...input, actions: [] }))
  define("coding.detach", (sender, { attachmentId }) => {
    attachments.owned(sender, attachmentId).link.release()
    return null
  })
  define("coding.lease", async (sender, { attachmentId, worker }, signal) => {
    const { link } = attachments.owned(sender, attachmentId)
    await link.verify()
    const leaseId = await workers.acquire(sender.id, attachmentId, worker, AbortSignal.any([link.signal, signal]))
    return { leaseId }
  })
  define("coding.releaseWorker", (sender, { leaseId }) => {
    workers.release(sender.id, leaseId)
    return null
  })
  if (!sharing || !reviews) return { capabilities: contributions() }

  const { requests, contexts, suggestions } = sharing
  define("coding.capture", (sender, input) => contexts.capture(attachments.owned(sender, input.attachmentId), input))
  define("coding.release", (sender, { attachmentId, contextId }) => {
    contexts.release(attachments.owned(sender, attachmentId), contextId)
    return null
  })
  define("coding.answer", (sender, input) => {
    requests.answer(sender, input)
    return null
  })
  define("coding.cancel", (sender, { requestId }) => {
    requests.cancel(sender, requestId)
    return null
  })
  define("coding.review", async (sender, { attachmentId, input }) => {
    const session = attachments.owned(sender, attachmentId)
    if (input.roomId !== session.roomId || input.logEpoch !== session.logEpoch ||
      ("anchor" in input && input.anchor.workspaceId !== session.workspaceId)) {
      throw new CommandError("forbidden", "This review belongs to a different project.")
    }
    if ("anchor" in input) await checkFile(session.link, input.anchor)
    else await session.link.verify()
    return reviews.append(input, YOU_AUTHOR)
  })
  define("coding.consent", (sender, input) => suggestions.consent(attachments.owned(sender, input.attachmentId), input))
  define("coding.changed", (sender, input) => suggestions.changed(attachments.owned(sender, input.attachmentId), input))
  return { capabilities: contributions(contexts) }
}
