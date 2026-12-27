import {
  CommandError,
  CANCEL,
  MAX_PRIVATE_REQUEST_BYTES,
  MAX_PRIVATE_ANSWER_BYTES,
  WAITS_FOR_PERSON,
  type CommandName,
  type CommandPayloads,
  type CommandReplies,
  type InvocationContext,
  type OperationClient,
  type OperationDefinition,
  type OperationInfo,
  type OperationName,
  type OperationPolicy,
  type OperationResult,
  type SurfaceClient,
  type WireEvent,
  localPolicy,
  operations,
  describeOperation,
  type DefineOperation,
  MAX_OPERATION_RESULT_BYTES,
  DESCRIBE,
  INVOKE,
} from "@duck/contracts"

export { CommandError }

/** A command this build names but cannot serve yet (§11). */
export class CommandUnavailableError extends CommandError {
  constructor(message: string) {
    super("unavailable", message)
    this.name = "CommandUnavailableError"
  }
}

/** A command that read its payload and will not run it, such as a watch entry that is no path (§7, §11). */
export class CommandRefusedError extends CommandError {
  constructor(message: string) {
    super("refused", message)
    this.name = "CommandRefusedError"
  }
}

/** Session services provided by the host, never taken from request data. */
export interface CommandClient {
  readonly sender?: InvocationContext["sender"]
  send(event: WireEvent): void
  snapshot(roomId?: string): Promise<void>
  readonly id?: string
  readonly surface?: SurfaceClient
  readonly signal?: AbortSignal
}

export type CommandHandler<K extends OperationName> = (
  payload: CommandPayloads[K],
  client: CommandClient,
) => CommandReplies[K] | Promise<CommandReplies[K]>

type Handler = (payload: unknown, client: CommandClient & InvocationContext) => unknown

export interface CommandTable {
  on<K extends OperationName>(name: K, handler: CommandHandler<K>): () => void
  define: DefineOperation<() => void>
  execution(id: string, input: unknown): "parallel" | "control" | { key: string }
  has(name: CommandName): boolean
  describe(surface: SurfaceClient): OperationInfo[]
  invoke(
    id: string,
    input: unknown,
    client: CommandClient & InvocationContext,
  ): Promise<OperationResult>
  idle(): Promise<void>
  direct(surface: "cli" | "mcp"): OperationClient
  handle(
    name: string,
    payload: unknown,
    client: CommandClient,
  ): Promise<{ handled: boolean; payload?: unknown }>
}

interface Entry {
  definition: OperationDefinition
  info: OperationInfo
  scoped: Map<SurfaceClient, OperationInfo>
  handler: Handler
}

export function createCommandTable(policy: OperationPolicy = localPolicy): CommandTable {
  const entries = new Map<string, Entry>()
  const pending = new Set<Promise<OperationResult>>()

  function register(id: string, definition: OperationDefinition, handler: Handler) {
    if (entries.has(id) || id === INVOKE || id === DESCRIBE || id === CANCEL)
      throw new Error(`Duplicate operation ${id}`)
    const scoped = new Map<SurfaceClient, OperationInfo>()
    for (const surface of definition.expose) {
      const input = definition.inputBySurface?.[surface]
      if (input) scoped.set(surface, describeOperation(id, { ...definition, input }))
    }
    const entry = { definition, info: describeOperation(id, definition), scoped, handler }
    entries.set(id, entry)
    return () => {
      if (entries.get(id) === entry) entries.delete(id)
    }
  }

  function describe(surface: SurfaceClient) {
    return [...entries.values()]
      .filter(({ info, definition }) => policy(info.id, definition, surface))
      .map(({ info, scoped }) => scoped.get(surface) ?? info)
      .sort((a, b) => a.id.localeCompare(b.id))
  }

  async function handle(id: string, input: unknown, client: CommandClient) {
    const surface = client.surface ?? "web"
    const entry = entries.get(id)
    const definition: OperationDefinition | undefined =
      entry?.definition ??
      (Object.hasOwn(operations, id) ? operations[id as OperationName] : undefined)
    if (!definition) return { handled: false }
    if (!policy(id, definition, surface)) throw new CommandRefusedError("Operation denied")
    if (definition.browserOnly) {
      if (!client.sender || surface !== "web" || client.sender.signal.aborted) {
        throw new CommandError("forbidden", "This operation needs a live app window.")
      }
      const limit = definition.execution === "control" ? MAX_PRIVATE_ANSWER_BYTES : MAX_PRIVATE_REQUEST_BYTES
      if (Buffer.byteLength(JSON.stringify(input) ?? "") > limit) {
        throw new CommandError("too_large", "Private request exceeds the size limit.")
      }
    }
    if (client.signal?.aborted) throw new CommandError("cancelled", "Request cancelled")
    const parsed = (definition.inputBySurface?.[surface] ?? definition.input).safeParse(input)
    if (!parsed.success) {
      if (definition.browserOnly) throw new CommandError("invalid", "Invalid private operation input.")
      const field = parsed.error.issues[0]?.path.join(".")
      throw new CommandRefusedError(`bad ${id} payload${field ? " at " + field : ""}`)
    }
    if (!entry) throw new CommandUnavailableError(`${id} is unavailable`)
    const result = await entry.handler(parsed.data, { ...client, surface })
    if (definition.browserOnly && (client.signal?.aborted || client.sender?.signal.aborted)) {
      throw new CommandError("cancelled", "Request cancelled")
    }
    const output = (definition.outputBySurface?.[surface] ?? definition.output).safeParse(result)
    if (!output.success) throw new CommandError("failed", `Invalid ${id} result`)
    return { handled: true, payload: output.data }
  }

  async function dispatch(
    id: string,
    input: unknown,
    client: CommandClient & InvocationContext,
  ): Promise<OperationResult> {
    try {
      const result = await handle(id, input, client)
      if (!result.handled) throw new CommandError("unsupported", "Unknown operation")
      // Direct and remote callers see the same JSON value, even for plugin-defined outputs.
      const json = JSON.stringify(result.payload)
      if (json === undefined) throw new CommandError("failed", "Missing operation result")
      const limit = entries.get(id)?.definition.browserOnly ? MAX_PRIVATE_ANSWER_BYTES : MAX_OPERATION_RESULT_BYTES
      if (Buffer.byteLength(json) > limit) {
        throw new CommandError("too_large", "Operation result exceeds the response limit")
      }
      return { ok: true, payload: JSON.parse(json) }
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof CommandError
            ? { code: error.code, message: error.message }
            : { code: "failed", message: "Operation failed" },
      }
    }
  }

  const invoke: CommandTable["invoke"] = (id, input, client) => {
    const task = dispatch(id, input, client)
    pending.add(task)
    void task.then(() => pending.delete(task))
    return task
  }

  return {
    execution(id, input) {
      const definition = entries.get(id)?.definition
      const policy = definition?.execution ?? (WAITS_FOR_PERSON[id] ? "parallel" : "ordered")
      if (policy === "ordered") return { key: "ordered" }
      if (typeof policy === "string") return policy
      const parsed = definition?.input.safeParse(input)
      const value = parsed?.success && (parsed.data as Record<string, unknown> | null)?.[policy.key]
      return { key: JSON.stringify([policy.key, value]) }
    },
    on: (name, handler) => register(name, operations[name], handler as Handler),
    define(id, definition, handler) {
      if (Object.hasOwn(operations, id)) throw new Error(`Reserved operation ${id}`)
      return register(id, definition, (input, { surface, id, signal, sender }) =>
        handler(input as Parameters<typeof handler>[0], { surface, id, signal, sender }),
      )
    },
    has: (name) => entries.has(name),
    describe,
    handle,
    invoke,
    async idle() {
      await Promise.all(pending)
    },
    direct(surface) {
      const scope = new AbortController()
      return {
        describe: async () => describe(surface),
        invoke: (id, input, signal) =>
          invoke(id, input, {
            surface,
            signal: signal ? AbortSignal.any([scope.signal, signal]) : scope.signal,
            send() {},
            snapshot: async () => {
              throw new CommandRefusedError("No interactive session")
            },
          }),
        close: () => scope.abort(),
      }
    },
  }
}
