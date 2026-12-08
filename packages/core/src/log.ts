/**
 * One logger for the whole core: hook failures, overruns and plugin load
 * reports are read back from it (§2, §11). Entries are kept in a bounded ring
 * so the config page can show what happened without a log file to parse.
 */

import type { LogEntry, LogLevel, LogPort } from "@duck/contracts"

export type { LogEntry, LogLevel }

/** Writes one line under the scope the caller names (§2, §11). */
export type LogMethod = (scope: string, message: string, data?: Record<string, unknown>) => void

/** The core's log: a level per line kind, each taking the scope it is written under. */
export interface Logger {
  debug: LogMethod
  info: LogMethod
  warn: LogMethod
  error: LogMethod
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

/**
 * The same log with the scope fixed: what the host hands a plugin, so every line a plugin
 * writes is read back as that plugin's (§2, §11).
 */
export function scopedLog(log: Logger, scope: string): LogPort {
  return {
    debug: (message, data) => log.debug(scope, message, data),
    info: (message, data) => log.info(scope, message, data),
    warn: (message, data) => log.warn(scope, message, data),
    error: (message, data) => log.error(scope, message, data),
  }
}
