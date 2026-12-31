import type { DuckSpec } from "./duck"
import type { BrowserSender } from "./operation"

/** An in-memory attachment to the draft in the window which owns the capture. */
export interface ComposerContext {
  contextId: string
  ticket: string
  label: string
  detail?: string
  /** The window may still retry a lost receipt after this deadline, but cannot claim a new post. */
  claimBy?: number
  signal?: AbortSignal
  onRelease?: () => void
}

/** A single authorized recipient. No secret or excerpt belongs in the room log. */
export interface ProtectedTurn {
  readonly signal: AbortSignal
  authorize(spec: DuckSpec): Promise<void>
  instruction(turnId: string, signal?: AbortSignal): Promise<{ text: string; path?: string }>
  release(): void
}

export interface MessageReservation {
  /** Called exactly once with the committed public id, before dispatch. */
  bind(messageId: string): void
  turn(duckId: string): ProtectedTurn | undefined
  release(): void
}

export interface MessageContextProvider {
  reserve(input: {
    roomId: string
    sendId: string
    contextId: string
    ticket: string
    sender: BrowserSender
    recipients: readonly string[]
  }): Promise<MessageReservation>
}

export interface MessageContextPort {
  register(provider: MessageContextProvider): () => void
  logEpoch(roomId: string): Promise<number>
}
