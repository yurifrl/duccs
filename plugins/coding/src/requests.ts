import { isDeepStrictEqual } from "node:util"

import {
  type BrowserSender, CODING_ID, CODING_LIMITS, CODING_VERSION,
  type CodingAnswer, type CodingEvidence, type CodingRead, type CodingRequest,
  codingReads, CommandError, MAX_PARALLEL_REQUESTS, MAX_PRIVATE_REQUEST_BYTES,
  MAX_PROCESS_REQUESTS, MAX_TOOL_OUTPUT_BYTES,
} from "@duck/contracts"

import { withinRunMemory } from "./permissions"

interface PrivateRead {
  sender: BrowserSender
  ticket: string
  turnId: string
  attachmentId: string
  action: CodingRead
  args: unknown
  expected: CodingEvidence
  signal: AbortSignal
}

interface Subscriber {
  settle(value: unknown, error?: CommandError): void
}

interface Pending {
  sender: BrowserSender
  request: CodingRequest
  subscribers: Set<Subscriber>
  timer: ReturnType<typeof setTimeout>
}

/** Each plugin instance owns its reads. Only the original socket can answer or cancel. */
export function createRequests() {
  const pending = new Map<string, Pending>()

  function finish(item: Pending, value: unknown, failure?: CommandError, notify = false) {
    const { sender, request } = item
    if (!pending.delete(request.requestId)) return
    clearTimeout(item.timer)
    for (const subscriber of item.subscribers) subscriber.settle(value, failure)
    item.subscribers.clear()
    if (notify && !sender.signal.aborted) {
      try {
        sender.send({ pluginId: CODING_ID, type: "plugin.cancel", payload: { requestId: request.requestId } })
      } catch {
        // The socket can close between the signal check and the send.
      }
    }
  }

  function read(input: PrivateRead): Promise<unknown> {
    const { sender, action, ticket, attachmentId, expected, turnId } = input
    const signal = AbortSignal.any([sender.signal, input.signal])
    if (signal.aborted) throw new CommandError("cancelled", "Read cancelled.")
    const parsed = codingReads[action].args.safeParse(input.args)
    if (!parsed.success) throw new CommandError("invalid", "Invalid query parameters.")
    const args = parsed.data
    if (action === "memory" && !expected.stop && !withinRunMemory(expected, codingReads.memory.args.parse(args))) {
      throw new CommandError("forbidden", "Outside the shared memory range.")
    }
    const local = [...pending.values()].filter((item) => item.sender.id === sender.id)
    const shared = local.find(({ request }) => request.ticket === ticket && request.turnId === turnId &&
      request.action === action && request.attachmentId === attachmentId &&
      isDeepStrictEqual(request.expected, expected) && isDeepStrictEqual(request.args, args))
    if (!shared && (local.length >= MAX_PARALLEL_REQUESTS || pending.size >= MAX_PROCESS_REQUESTS)) {
      throw new CommandError("busy", "Private reads are at capacity.")
    }
    const request: CodingRequest = shared?.request ?? {
      version: CODING_VERSION, requestId: crypto.randomUUID(), attachmentId, ticket, turnId,
      expected, action, args, deadline: Date.now() + CODING_LIMITS.readMs,
    }
    if (Buffer.byteLength(JSON.stringify(request)) > MAX_PRIVATE_REQUEST_BYTES) {
      throw new CommandError("too_large", "Query exceeds the request limit.")
    }
    const item: Pending = shared ?? {
      sender, request, subscribers: new Set(),
      timer: setTimeout(() => finish(item, undefined, new CommandError("timeout", "Read timed out."), true),
        CODING_LIMITS.readMs),
    }
    return new Promise((resolve, reject) => {
      function abort() {
        item.subscribers.delete(subscriber)
        reject(new CommandError(sender.signal.aborted ? "unavailable" : "cancelled", "Read cancelled."))
        if (!item.subscribers.size) finish(item, undefined, undefined, true)
      }
      const subscriber: Subscriber = {
        settle(value, error) {
          signal.removeEventListener("abort", abort)
          if (error) reject(error)
          else resolve(value)
        },
      }
      item.subscribers.add(subscriber)
      signal.addEventListener("abort", abort, { once: true })
      if (shared) return
      pending.set(request.requestId, item)
      try {
        sender.send({ pluginId: CODING_ID, type: "plugin.request", payload: request })
      } catch {
        finish(item, undefined, new CommandError("unavailable", "Could not reach the capturing window."))
      }
    })
  }

  function owned(sender: BrowserSender, requestId: string) {
    const item = pending.get(requestId)
    if (item && item.sender.id !== sender.id) throw new CommandError("forbidden", "Wrong window.")
    return item
  }

  function answer(sender: BrowserSender, answer: CodingAnswer) {
    const item = owned(sender, answer.requestId)
    if (!item) throw new CommandError("stale", "This request is no longer pending.")
    const { request } = item
    if (request.attachmentId !== answer.attachmentId || !isDeepStrictEqual(request.expected, answer.expected)) {
      throw new CommandError("stale", "The reply is for different evidence.")
    }
    if (request.deadline <= Date.now()) {
      const error = new CommandError("timeout", "Read timed out.")
      finish(item, undefined, error)
      throw error
    }
    if (!answer.result.ok) {
      finish(item, undefined, new CommandError(answer.result.error.code, "The window cannot provide that result."))
      return
    }
    const result = codingReads[request.action].result.safeParse(answer.result.payload)
    if (!result.success || (request.action === "memory" &&
      (!("bytes" in result.data) || result.data.bytes.length !== codingReads.memory.args.parse(request.args).count))) {
      finish(item, undefined, new CommandError("invalid", "Invalid result from the capturing window."))
      return
    }
    if (Buffer.byteLength(JSON.stringify(result.data)) > MAX_TOOL_OUTPUT_BYTES) {
      finish(item, undefined, new CommandError("too_large", "The result exceeds the read limit."))
      return
    }
    finish(item, result.data)
  }

  function cancel(sender: BrowserSender, requestId: string) {
    const item = owned(sender, requestId)
    if (item) finish(item, undefined, new CommandError("cancelled", "Read cancelled."))
  }

  return { read, answer, cancel, size: () => pending.size }
}
