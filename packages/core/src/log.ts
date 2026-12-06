/**
 * One logger for the whole core: hook failures, overruns and plugin load
 * reports are read back from it (§2, §11). Entries are kept in a bounded ring
 * so the config page can show what happened without a log file to parse.
 */

export type LogLevel = "debug" | "info" | "warn" | "error"

/** One line the core wrote. `data` carries whatever the caller attaches. */
export interface LogEntry {
  level: LogLevel
  scope: string
  message: string
  at: number
  data?: Record<string, unknown>
}

export interface Logger {
  debug(scope: string, message: string, data?: Record<string, unknown>): void
  info(scope: string, message: string, data?: Record<string, unknown>): void
  warn(scope: string, message: string, data?: Record<string, unknown>): void
  error(scope: string, message: string, data?: Record<string, unknown>): void
  /** The entries kept so far, oldest first. */
  entries(): LogEntry[]
}

export interface LoggerOptions {
  /** Where each entry goes besides the ring; the console by default. */
  sink?: (entry: LogEntry) => void
  /** How many entries to keep, oldest dropped first. */
  keep?: number
  now?: () => number
}

export type LogMethod = (scope: string, message: string, data?: Record<string, unknown>) => void

const DEFAULT_KEEP = 500

/** One error, as a log line can hold it. */
export function describeError(error: unknown): string {
  if (error instanceof Error) return error.stack ?? `${error.name}: ${error.message}`
  return String(error)
}

function consoleSink(entry: LogEntry): void {
  const line = `[${entry.scope}] ${entry.message}`
  const detail = entry.data ? ` ${JSON.stringify(entry.data)}` : ""
  if (entry.level === "error") console.error(line, detail)
  else if (entry.level === "warn") console.warn(line, detail)
  else if (entry.level === "debug") console.debug(line, detail)
  else console.info(line, detail)
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const sink = options.sink ?? consoleSink
  const keep = Math.max(1, Math.floor(options.keep ?? DEFAULT_KEEP))
  const now = options.now ?? Date.now
  const kept: LogEntry[] = []

  const write =
    (level: LogLevel): LogMethod =>
    (scope, message, data) => {
      const entry: LogEntry = { level, scope, message, at: now() }
      if (data) entry.data = data
      kept.push(entry)
      if (kept.length > keep) kept.splice(0, kept.length - keep)
      sink(entry)
    }

  return {
    debug: write("debug"),
    info: write("info"),
    warn: write("warn"),
    error: write("error"),
    entries: () => kept.slice(),
  }
}
