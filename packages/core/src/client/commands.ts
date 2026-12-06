import type { CommandName, CommandPayloads, WireEvent } from "@duck/contracts"

/**
 * The command dispatch table (§11). The connection owns the protocol; the
 * package that names a command owns its handler and registers it here, so a
 * command whose part of the app is not built yet is refused by name instead of
 * being answered with a guess.
 */
/**
 * A command this build names but cannot serve yet: the reply carries the reason
 * under its own code, so the client shows why instead of a failed request (§11).
 */
export class CommandUnavailableError extends Error {
  readonly code = "unavailable"

  constructor(message: string) {
    super(message)
    this.name = "CommandUnavailableError"
  }
}

/** What a handler is given besides its payload. */
export interface CommandClient {
  /** Sends one of the core's events to the client that asked. */
  send(event: WireEvent): void
  /** Sends this client a snapshot, of one room when it names one (§11). */
  snapshot(roomId?: string): Promise<void>
  /** The frame's id, so the reply can name the command it answers (§11). */
  readonly id?: string
}

/**
 * A command's handler. What it returns is the reply's payload, so a command
 * that has an answer hands it back instead of inventing an event for it.
 */
export type CommandHandler<K extends CommandName> = (
  payload: CommandPayloads[K],
  client: CommandClient,
) => unknown | Promise<unknown>

export interface CommandTable {
  /** Registers one command's handler; a second registration replaces the first. */
  on<K extends CommandName>(name: K, handler: CommandHandler<K>): () => void
  has(name: CommandName): boolean
  /** Runs the handler; `handled: false` when nobody registered one. */
  handle(
    name: CommandName,
    payload: CommandPayloads[CommandName],
    client: CommandClient,
  ): Promise<{ handled: boolean; payload?: unknown }>
}

type AnyHandler = (payload: unknown, client: CommandClient) => unknown

export function createCommandTable(): CommandTable {
  const handlers: Record<string, AnyHandler> = {}

  return {
    on(name, handler) {
      const registered = handler as AnyHandler
      handlers[name] = registered
      return () => {
        if (handlers[name] === registered) delete handlers[name]
      }
    },

    has: (name) => name in handlers,

    async handle(name, payload, client) {
      const handler = handlers[name]
      if (!handler) return { handled: false }
      return { handled: true, payload: await handler(payload, client) }
    },
  }
}
