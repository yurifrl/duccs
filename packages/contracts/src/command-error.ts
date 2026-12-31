/** The mark every copy of `CommandError` leaves on what it makes, whichever bundle the copy is in. */
const MADE = Symbol.for("ducc.CommandError")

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
    Object.defineProperty(this, MADE, { value: true })
  }

  /**
   * A plugin packaged as its own bundle carries its own copy of this class, and the core that
   * catches what the plugin throws holds another. An error is this kind of error to both, so
   * `instanceof CommandError` asks for the mark and not for which copy made it. Without this a
   * packaged plugin's own words were replaced by the generic failure. A subclass keeps the
   * ordinary test: it is told apart from its parent, and only the copy that defines it makes one.
   */
  static [Symbol.hasInstance](value: unknown): boolean {
    if (this !== CommandError) return Function.prototype[Symbol.hasInstance].call(this, value)
    return typeof value === "object" && value !== null && (value as Record<symbol, unknown>)[MADE] === true
  }
}

/** What a command line program exits with: 0 when it worked, 2 when it was misused, 3 when
 * what it asked for was refused, and 1 for any other failure. */
export function exitCode(error?: { code: string }): number {
  if (!error) return 0
  if (error.code === "usage") return 2
  return error.code === "refused" ? 3 : 1
}

/** Reject a stale edit before committing any part of it. Null identifies unreadable data. */
export function checkVersion(expected: number | null, current: number | null): void {
  if (expected !== current) {
    throw new CommandError("stale", "Version conflict. The saved version changed. Compare your changes with the latest version.")
  }
}
