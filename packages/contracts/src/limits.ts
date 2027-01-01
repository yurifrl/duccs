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

/** A file search waits this long after the last keystroke, in ms, so typing asks once (§7). */
export const SEARCH_DEBOUNCE_MS = 200

/**
 * The machine's file dialog is killed after this long, in ms: a panel nobody answers
 * (a modal permission prompt, a dialog behind a closed session) must not hold a command
 * open forever (§7).
 */
export const PICK_DEADLINE_MS = 600_000

/** The files tab lists at most this many files under one watch entry (§6). */
export const MAX_TREE_FILES = 50

/** A typed prefix offers at most this many paths for the field to complete (§6, §7). */
export const MAX_PATH_CHOICES = 50

/** Wakes per causality; a fan-out beyond this is refused (§4). */
export const MAX_WAKES_PER_CAUSALITY = 32

/** Wake chains deeper than this are refused (§4). */
export const MAX_WAKE_DEPTH = 4

/** A duck may call another duck this many levels deep (§4). */
export const MAX_DUCK_CALL_DEPTH = 3

/** One duck-to-duck call gives up after this long, in ms (§4). */
export const DUCK_CALL_TIMEOUT_MS = 120_000

/**
 * How long the turn loop sleeps between looks at the calls the engine parked, in ms: the engine
 * pushes no event when a call parks, so the loop has to look (§5).
 */
export const DRIVE_POLL_MS = 50

/** How many times a turn the provider refused in passing is offered again (§5). */
export const PROVIDER_RETRIES = 2

/** The pause before a refused turn is offered again, in ms, multiplied by the attempt (§5). */
export const PROVIDER_RETRY_PAUSE_MS = 400

/**
 * Ducks that run a turn in one room at the same time, unless the room says otherwise; the next one
 * starts when a place frees (§4). A duck runs one turn at a time in a room, so this is also how many
 * ducks answer at once.
 */
export const DEFAULT_PARALLEL_TURNS_PER_ROOM = 2

/** The most a room may set its turns at once to (§4). */
export const MAX_PARALLEL_TURNS_PER_ROOM = 8

/** How sure the channel agent's quick check must be before a duck wakes, unless the room says otherwise (§4). */
export const DEFAULT_CHANNEL_CERTAINTY = 0.6

/** Pending questions per conversation, in addition to the currently running turn. */
export const MAX_PENDING_MANUAL_TURNS = 16

/** Ducks that may start per save; a room's `fanOutPerSave` starts at this (§4). */
export const MAX_FANOUT_PER_SAVE = 4

/** Catch-up after a reopen reads at most this many changed files per room (§4). */
export const CATCH_UP_FILES_PER_ROOM = 20

/**
 * How much watched-file text a message's turn carries, in bytes: the files a room watches are shown
 * to the duck that answers, whole, up to this much; a file past it is named and left to the duck's
 * tools (§4).
 */
export const MAX_WATCHED_INPUT_BYTES = 65_536

/** A file above this size is a change record that says it was too large to diff, in bytes (§4). */
export const MAX_DIFF_FILE_BYTES = 1_048_576

/** How deep a nested object schema of a duck's sheet is drawn as fields; deeper is one text field of raw JSON (§3). */
export const SCHEMA_FORM_MAX_DEPTH = 3

/** The interface's editor reads and writes a file of at most this size, in bytes (§10). */
export const MAX_EDIT_FILE_BYTES = 1_048_576

/** Shared by the host, browser workers and private coding operations. */
export const CODING_LIMITS = {
  captures: 8, bytes: 32 * 1024 * 1024, claimMs: 30_000, lifetimeMs: 300_000, readMs: 30_000,
  files: 512, projectBytes: 16 * 1024 * 1024, fileBytes: MAX_EDIT_FILE_BYTES,
  workers: 4, processWorkers: 8, queueMs: 10_000,
  semanticMs: 20_000, buildMs: 60_000, runMs: 10_000, inspectionMs: 30_000, memoryBytes: 256,
  guestMemoryBytes: 256 * 1024 ** 2, runOutputBytes: 1024 ** 2,
  reportBytes: 32 * 1024 ** 2, expandedReportBytes: 128 * 1024 ** 2,
  reportStacks: 100_000, reportFrames: 256, reportMs: 15_000,
  activeCauses: 128, groupMs: 500,
} as const

/** Maximum number of concurrent file reads within one room’s baseline or catch-up. */
export const MAX_WATCH_READS = 8

/** A diff is computed in a pool of this many Workers (§11). */
export const DIFF_WORKERS = 2

/** One shell command runs for at most this long before the core stops it, in ms (§7). */
export const MAX_TOOL_TIMEOUT_MS = 300_000

/** A tool's output is cut at this many bytes and reported truncated (§7). */
export const MAX_TOOL_OUTPUT_BYTES = 65_536

/** A `list` or `search` answers at most this many entries (§7). */
export const MAX_TOOL_LIST_ENTRIES = 500

/** A room log segment closes at this many messages (§12). */
export const SEGMENT_MAX_MESSAGES = 200

/** A room log segment closes at this many bytes (§12). */
export const SEGMENT_MAX_BYTES = 262_144

/** The reaction record is pruned after this many days (§8). */
export const REACTION_RECORD_TTL_DAYS = 30

/** The prompt workshop keeps this many change records per room (§8). */
export const CHANGE_RECORDS_PER_ROOM = 50

/** A routine's interval schedule never fires more often than this, in ms (§3). */
export const MIN_SCHEDULE_MS = 60_000

/**
 * A room's last line is cut at this many characters: the line sits in the log index, which every
 * connection holds for every room, so it stays short enough to travel with each patch (§11, §12).
 */
export const MAX_ROOM_LINE_CHARS = 120

/** A tool that builds a surface commits progress at most once per this interval, in ms (§6). */
export const SURFACE_PROGRESS_MIN_CALL_MS = 1000

/** One file of a published page may be at most this large, in bytes (§6). */
export const MAX_PAGE_FILE_BYTES = 1_048_576

/** A published page may carry at most this many files (§6). */
export const MAX_PAGE_FILES = 200

/** A published page may be at most this large in total, in bytes (§6). */
export const MAX_PAGE_BYTES = 8_388_608

/**
 * One picture may be at most this large, in bytes, and this long on its longer edge, in pixels: the
 * most the model libraries accept (4,718,592 characters of base64, 2000 by 2000).
 */
export const MAX_PICTURE_BYTES = 3_538_944
export const MAX_PICTURE_EDGE_PX = 2000

/** One message may carry at most this many pictures, and this many bytes of them together. */
export const MAX_MESSAGE_PICTURES = 6
export const MAX_MESSAGE_PICTURE_BYTES = 10 * 1024 * 1024

/** An uploaded picture that no message holds is removed after this long, in ms. */
export const UNPOSTED_PICTURE_TTL_MS = 86_400_000

/** A shell command that sets no timeout of its own runs for at most this long, in ms (§7). */
export const SHELL_TIMEOUT_MS = 120_000

/** A read tool answers with at most this many bytes of one file, and says when it cut (§7). */
export const MAX_TOOL_READ_BYTES = 1_048_576

/** A search skips a file larger than this, in bytes (§4, §7). */
export const MAX_SEARCH_FILE_BYTES = 1_048_576

/** A search answers with at most this many files scanned (§4). */
export const MAX_SEARCH_SCAN_FILES = 2000

/** A search over the project's change records answers at most this many matches (§4). */
export const MAX_SEARCH_MATCHES = 50

/** A search tool scoped to one folder answers at most this many matches (§7). */
export const MAX_TOOL_SEARCH_MATCHES = 200

/** Fetching one page off the network gives up after this long, in ms (§5, §7). */
export const PAGE_FETCH_TIMEOUT_MS = 10_000

/** A fetched doc page is cached this long, in ms (§7). */
export const DOC_CACHE_TTL_MS = 600_000

/** The docs tool caches at most this many pages (§7). */
export const DOC_CACHE_MAX_PAGES = 32

/** One market source's `git` run is killed after this long, in ms: a source that stops answering must not hold an install open (§9). */
export const GIT_FETCH_TIMEOUT_MS = 120_000

/** One connection waits this long on a busy database, in ms (§12). */
export const SQLITE_BUSY_TIMEOUT_MS = 5000

/**
 * A command the client is still waiting on after this long, in ms, is given up on: a reply lost
 * on a live socket would otherwise leave the caller waiting on a promise nothing settles. Above
 * the file dialog's own deadline and a tool's limit, because a command that runs a whole turn
 * legitimately waits that long (§11).
 */
export const COMMAND_TIMEOUT_MS = 1_200_000

/** Browser dispatch admission. Replies and cancellation never take a work slot. */
export const MAX_PARALLEL_REQUESTS = 8
export const MAX_PROCESS_REQUESTS = 64
export const MAX_PRIVATE_REQUEST_BYTES = 64 * 1024
export const MAX_PRIVATE_ANSWER_BYTES = 96 * 1024

/** Maximum UTF-8 JSON payload for a single operation response. */
export const MAX_OPERATION_RESULT_BYTES = 16 * 1024 * 1024

/** The wire contract's version, matched by both ends (§11). */
export const WIRE_VERSION = 1

/** The schema version row written into the database (§12). */
export const SCHEMA_VERSION = 1
