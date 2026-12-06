/**
 * Every quantity the design pins (Non-Functional Requirements), stated once.
 * Nothing in another package re-declares one.
 */

/** A save group settles after this much quiet, in ms (§4). */
export const SAVE_GROUP_QUIET_MS = 200

/** A save group never waits longer than this before settling, in ms (§4). */
export const SAVE_GROUP_CEILING_MS = 2000

/** The unread mark appears this long after the first save of a group, in ms (§4). */
export const MARK_LATENCY_TARGET_MS = 1000

/** A model duck's first rendered element appears this long after the save, in ms (§4). */
export const FIRST_PART_TARGET_MS = 8000

/** One hook handler has this long before it is detached, in ms (§2). */
export const HOOK_DEADLINE_MS = 250

/** Wakes per causality; a fan-out beyond this is refused (§4). */
export const MAX_WAKES_PER_CAUSALITY = 32

/** Wake chains deeper than this are refused (§4). */
export const MAX_WAKE_DEPTH = 4

/** A duck may call another duck this many levels deep (§4). */
export const MAX_DUCK_CALL_DEPTH = 3

/** One duck-to-duck call gives up after this long, in ms (§4). */
export const DUCK_CALL_TIMEOUT_MS = 120_000

/** Ducks that may start per save; a room's `fanOutPerSave` starts at this (§4). */
export const MAX_FANOUT_PER_SAVE = 4

/** Catch-up after a reopen reads at most this many changed files per room (§4). */
export const CATCH_UP_FILES_PER_ROOM = 20

/** A file above this size is a change record that says it was too large to diff, in bytes (§4). */
export const MAX_DIFF_FILE_BYTES = 1_048_576

/** A diff is computed in a pool of this many Workers (§11). */
export const DIFF_WORKERS = 2

/** A room log segment closes at this many messages (§12). */
export const SEGMENT_MAX_MESSAGES = 200

/** A room log segment closes at this many bytes (§12). */
export const SEGMENT_MAX_BYTES = 262_144

/** The reaction record is pruned after this many days (§8). */
export const REACTION_RECORD_TTL_DAYS = 30

/** The prompt workshop keeps this many change records per room (§8). */
export const CHANGE_RECORDS_PER_ROOM = 50

/** A tool that builds a surface commits progress at most once per this interval, in ms (§6). */
export const SURFACE_PROGRESS_MIN_CALL_MS = 1000

/** One connection waits this long on a busy database, in ms (§12). */
export const SQLITE_BUSY_TIMEOUT_MS = 5000

/** The wire contract's version, matched by both ends (§11). */
export const WIRE_VERSION = 1

/** The schema version row written into the database (§12). */
export const SCHEMA_VERSION = 1
