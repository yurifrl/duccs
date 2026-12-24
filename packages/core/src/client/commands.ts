import {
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

/**
 * A command that answers with its own code and one line the client shows as is,
 * instead of the generic failure a thrown error becomes (§11).
 */
export class CommandError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = "CommandError"
    this.code = code
  }
}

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
  handler: Handler
}

export function createCommandTable(policy: OperationPolicy = localPolicy): CommandTable {
  const entries = new Map<string, Entry>()
  const pending = new Set<Promise<OperationResult>>()

  function register(id: string, definition: OperationDefinition, handler: Handler) {
    if (entries.has(id) || id === INVOKE || id === DESCRIBE)
      throw new Error(`Duplicate operation ${id}`)
    const entry = { definition, info: describeOperation(id, definition), handler }
    entries.set(id, entry)
    return () => {
      if (entries.get(id) === entry) entries.delete(id)
    }
  }

  function describe(surface: SurfaceClient) {
    return [...entries.values()]
      .filter(({ info, definition }) => policy(info.id, definition, surface))
      .map(({ info }) => info)
      .sort((a, b) => a.id.localeCompare(b.id))
  }

  async function handle(id: string, input: unknown, client: CommandClient) {
    const surface = client.surface ?? "web"
    const entry = entries.get(id)
    const definition =
      entry?.definition ??
      (Object.hasOwn(operations, id) ? operations[id as OperationName] : undefined)
    if (!definition) return { handled: false }
    if (!policy(id, definition, surface)) throw new CommandRefusedError("Operation denied")
    if (client.signal?.aborted) throw new CommandError("cancelled", "Request cancelled")
    const parsed = definition.input.safeParse(input)
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path.join(".")
      throw new CommandRefusedError(`bad ${id} payload${field ? " at " + field : ""}`)
    }
    if (!entry) throw new CommandUnavailableError(`${id} is unavailable`)
    const result = await entry.handler(parsed.data, { ...client, surface })
    const output = definition.output.safeParse(result)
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
      if (Buffer.byteLength(json) > MAX_OPERATION_RESULT_BYTES) {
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
    on: (name, handler) => register(name, operations[name], handler as Handler),
    define(id, definition, handler) {
      if (Object.hasOwn(operations, id)) throw new Error(`Reserved operation ${id}`)
      return register(id, definition, (input, { surface, id, signal }) =>
        handler(input as Parameters<typeof handler>[0], { surface, id, signal }),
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
