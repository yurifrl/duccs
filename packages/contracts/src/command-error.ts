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

/** Reject a stale edit before committing any part of it. Null identifies unreadable data. */
export function checkVersion(expected: number | null, current: number | null): void {
  if (expected !== current) {
    throw new CommandError("stale", "Version conflict. The saved version changed. Compare your changes with the latest version.")
  }
}
