import { randomUUID } from "node:crypto"

import {
  type DocumentWrite,
  type Message,
  type MessageAuthor,
  type MessagePart,
  MessageSchema,
  type MessageRef,
  type RoomLogIndexBody,
  type RoomLogLast,
  roomLast,
  roomLine,
  type RoomLogSegmentHeader,
  SEGMENT_MAX_BYTES,
  SEGMENT_MAX_MESSAGES,
  SYSTEM_AUTHOR,
  type Unread,
  UnreadSchema,
  YOU_AUTHOR,
} from "@duck/contracts"

import type { DocumentStore } from "../storage/documents"

/**
 * The room log (§6, §12): messages in the order they were posted, split into
 * segments that close at 200 messages or 256 KB. A message, the segment it
 * lands in, the index that names the segments and the unread marks it raises
 * are one commit, so a reader never sees a message the index has not counted.
 * The index also holds the room's last line, so a connection with another room
 * open shows this one without being sent its messages (§11).
 */

/** One segment's header, as the index lists it (§12). */
export type SegmentHeader = RoomLogSegmentHeader

/** A room's index: the segments it holds, and the last line the sidebar shows (§11, §12). */
export type RoomLogIndex = RoomLogIndexBody

interface SegmentBody {
  roomId: string
  index: number
  messages: Message[]
}

const INDEX_KIND = "room-log-index" as const
const SEGMENT_KIND = "room-log-segment" as const

/** The document id of one segment. */
export function segmentDocumentId(roomId: string, index: number): string {
  return `${roomId}:${index}`
}

/** The document id of one tab's unread mark. */
export function unreadDocumentId(roomId: string, tabId: string): string {
  return `${roomId}:${tabId}`
}

export interface AppendMessageInput {
  roomId: string
  author: MessageAuthor
  parts: MessagePart[]
  threadRoot?: string
  refs?: MessageRef[]
  /** The engine span of the turn that wrote it (§5). */
  turn?: Message["turn"]
  /** Epoch ms; the store's clock by default. */
  at?: number
  /** Tabs whose unread mark this message raises (§4). */
  unreadTabs?: readonly string[]
}

export interface RoomLogOptions {
  documents: DocumentStore
  now?: () => number
  /**
   * The tabs of one room, so a message a duck wrote raises the room's unread
   * marks in the same commit (§4). A message you wrote raises none.
   */
  tabIds?: (roomId: string) => Promise<readonly string[]>
}

export interface ReadOptions {
  /** Return what follows this message id. */
  after?: string
  limit?: number
}

/** One message rewritten in place: how a `running` card becomes its result (§4). */
export interface UpdateMessageInput {
  roomId: string
  messageId: string
  parts: MessagePart[]
  unreadTabs?: readonly string[]
}

/** One message taken back out of the log: how a running card is dropped (§4 step 6). */
export interface RemoveMessageInput {
  roomId: string
  messageId: string
}

export interface RoomLog {
  append(input: AppendMessageInput): Promise<Message>
  /** Rewrites one message's parts in its own segment; `undefined` when it is not there. */
  update(input: UpdateMessageInput): Promise<Message | undefined>
  /** Takes one message out of its segment; `false` when it is not there. */
  remove(input: RemoveMessageInput): Promise<boolean>
  /** Takes every message out of a room's log, in one commit; the next message starts it anew. */
  clear(roomId: string): Promise<void>
  /** Every message of a room, in post order, from `after` (exclusive) when given. */
  messages(roomId: string, options?: ReadOptions): Promise<Message[]>
}

export function openRoomLog(options: RoomLogOptions): RoomLog {
  const { documents } = options
  const now = options.now ?? Date.now

  async function readIndex(roomId: string): Promise<RoomLogIndex> {
    const document = await documents.read(INDEX_KIND, roomId)
    return document === undefined ? { roomId, segments: [] } : (document.body as RoomLogIndex)
  }

  async function segmentsOf(roomId: string): Promise<SegmentBody[]> {
    const stored = await documents.list(SEGMENT_KIND)
    return stored
      .filter((document) => document.id.startsWith(`${roomId}:`))
      .map((document) => document.body as SegmentBody)
      .sort((a, b) => a.index - b.index)
  }

  /** The unread marks one message raises, in the same commit as the message (§4). */
  async function unreadWrites(
    roomId: string,
    at: number,
    tabIds: readonly string[] | undefined,
  ): Promise<DocumentWrite[]> {
    const writes: DocumentWrite[] = []
    for (const tabId of tabIds ?? []) {
      const unread: Unread = UnreadSchema.parse({ roomId, tabId, at })
      writes.push({ kind: "unread", id: unreadDocumentId(roomId, tabId), body: unread })
    }
    return writes
  }

  /**
   * One write at a time per room. A write reads the room's index and segment, changes them and
   * writes them back, so two that overlap would each write over the other's message; ducks answer
   * at the same time, so they do overlap. A failed write does not hold the next one.
   */
  const writing = new Map<string, Promise<unknown>>()
  function inTurn<T>(roomId: string, write: () => Promise<T>): Promise<T> {
    const done = (writing.get(roomId) ?? Promise.resolve()).then(write, write)
    const settled = done.catch(() => {})
    writing.set(roomId, settled)
    void settled.then(() => {
      if (writing.get(roomId) === settled) writing.delete(roomId)
    })
    return done
  }

  return {
    append: (input) => inTurn(input.roomId, async () => {
      const at = input.at ?? now()
      const message = MessageSchema.parse({
        id: `msg_${randomUUID()}`,
        roomId: input.roomId,
        author: input.author,
        at,
        parts: input.parts,
        ...(input.threadRoot === undefined ? {} : { threadRoot: input.threadRoot }),
        ...(input.refs === undefined ? {} : { refs: input.refs }),
        ...(input.turn === undefined ? {} : { turn: input.turn }),
      })

      const index = await readIndex(input.roomId)
      const last = index.segments.at(-1)
      let header: SegmentHeader
      let segment: SegmentBody

      if (last === undefined || last.count >= SEGMENT_MAX_MESSAGES || last.bytes >= SEGMENT_MAX_BYTES) {
        header = { index: last === undefined ? 1 : last.index + 1, count: 0, bytes: 0 }
        segment = { roomId: input.roomId, index: header.index, messages: [] }
        index.segments.push(header)
      } else {
        header = { ...last }
        index.segments[index.segments.length - 1] = header
        segment = await readSegment(documents, last, input.roomId)
      }

      segment.messages.push(message)
      header.count += 1
      header.bytes += byteLength(message)

      // The line the sidebar shows is the newest one a person or duck wrote, so it can be derived
      // from the line before and the message that just arrived (§6).
      index.last = summaryAfter(index.last, message)

      const writes: DocumentWrite[] = [
        { kind: SEGMENT_KIND, id: segmentDocumentId(input.roomId, header.index), body: segment },
        { kind: INDEX_KIND, id: input.roomId, body: index },
      ]
      const raised =
        input.unreadTabs ??
        (input.author === YOU_AUTHOR ? [] : await options.tabIds?.(input.roomId))
      writes.push(...(await unreadWrites(input.roomId, at, raised)))

      await documents.commit({ documents: writes })
      return message
    }),

    update: (input) => inTurn(input.roomId, async () => {
      const index = await readIndex(input.roomId)
      for (const header of [...index.segments].reverse()) {
        const segment = await readSegment(documents, header, input.roomId)
        const at = segment.messages.findIndex((message) => message.id === input.messageId)
        if (at < 0) continue
        const before = segment.messages[at] as Message
        const after = MessageSchema.parse({ ...before, parts: input.parts })
        segment.messages[at] = after
        header.bytes += byteLength(after) - byteLength(before)
        // The line describes the newest message a person or duck wrote: editing that one rewrites
        // the line from the message itself, and editing any other leaves the summary alone (§6).
        if (index.last !== undefined && index.last.messageId === after.id) {
          index.last = { ...index.last, preview: roomLine(after) }
        }
        const writes: DocumentWrite[] = [
          { kind: SEGMENT_KIND, id: segmentDocumentId(input.roomId, header.index), body: segment },
          { kind: INDEX_KIND, id: input.roomId, body: index },
        ]
        writes.push(...(await unreadWrites(input.roomId, before.at, input.unreadTabs)))
        await documents.commit({ documents: writes })
        return after
      }
      return undefined
    }),

    remove: (input) => inTurn(input.roomId, async () => {
      const index = await readIndex(input.roomId)
      for (const header of [...index.segments].reverse()) {
        const segment = await readSegment(documents, header, input.roomId)
        const at = segment.messages.findIndex((message) => message.id === input.messageId)
        if (at < 0) continue
        const [gone] = segment.messages.splice(at, 1)
        if (gone === undefined) return false
        header.count -= 1
        header.bytes -= byteLength(gone)
        // Removing the message the line came from, or the newest one, leaves the summary describing
        // a message the log no longer ends at; only then is the log behind it read again (§6).
        const ends = index.last?.messageId === gone.id || index.last?.at === gone.at
        if (ends) await restate(documents, input.roomId, index, segment)
        await documents.commit({
          documents: [
            { kind: SEGMENT_KIND, id: segmentDocumentId(input.roomId, header.index), body: segment },
            { kind: INDEX_KIND, id: input.roomId, body: index },
          ],
        })
        return true
      }
      return false
    }),

    clear: (roomId) => inTurn(roomId, async () => {
      // A document is never deleted, so each segment is written back empty and the index names
      // none: the log reads as empty, and the next message opens segment one again.
      const writes: DocumentWrite[] = (await segmentsOf(roomId)).map((segment) => ({
        kind: SEGMENT_KIND,
        id: segmentDocumentId(roomId, segment.index),
        body: { roomId, index: segment.index, messages: [] } satisfies SegmentBody,
      }))
      const index: RoomLogIndex = { roomId, segments: [] }
      await documents.write([...writes, { kind: INDEX_KIND, id: roomId, body: index }])
    }),

    async messages(roomId, readOptions = {}) {
      const all: Message[] = []
      for (const segment of await segmentsOf(roomId)) all.push(...segment.messages)
      const start =
        readOptions.after === undefined
          ? 0
          : all.findIndex((message) => message.id === readOptions.after) + 1
      const from = start < 0 ? all.length : start
      const slice = all.slice(from)
      return readOptions.limit === undefined ? slice : slice.slice(0, readOptions.limit)
    },
  }
}

async function readSegment(
  documents: DocumentStore,
  segment: SegmentHeader,
  roomId: string,
): Promise<SegmentBody> {
  const document = await documents.read(SEGMENT_KIND, segmentDocumentId(roomId, segment.index))
  if (document === undefined) {
    return { roomId, index: segment.index, messages: [] }
  }
  return document.body as SegmentBody
}

/**
 * The index's last line once `message` joins the log (§6): its time is the newest message's, and its
 * line is the newest one a person or duck wrote, so a card arriving after a line moves the time and
 * leaves the line where it was.
 */
function summaryAfter(before: RoomLogLast | undefined, message: Message): RoomLogLast {
  if (message.author !== SYSTEM_AUTHOR) {
    return { at: message.at, preview: roomLine(message), messageId: message.id }
  }
  return before === undefined ? { at: message.at } : { ...before, at: message.at }
}

/**
 * Rewrites the index's last line from the log's own messages (§6), reading segments newest first
 * and stopping at the first that holds a line, so a room whose tail is all cards costs only the
 * segments it must. `edited` is a segment changed in memory, whose stored body still holds the
 * message as it was before.
 */
async function restate(
  documents: DocumentStore,
  roomId: string,
  index: RoomLogIndex,
  edited?: SegmentBody,
): Promise<void> {
  const gathered: Message[] = []
  let last: RoomLogLast | undefined
  for (const header of [...index.segments].reverse()) {
    const segment =
      edited !== undefined && edited.index === header.index
        ? edited
        : await readSegment(documents, header, roomId)
    gathered.unshift(...segment.messages)
    last = roomLast(gathered)
    if (last?.preview !== undefined) break
  }
  if (last === undefined) delete index.last
  else index.last = last
}

/**
 * Gives every stored index the last line its sidebar entry needs (§6, §12), once, before the core
 * answers anyone: an index written by a build that had no line, or whose line did not record the
 * message it came from. Each room costs only the segments its line needs.
 */
export async function fillSummaries(documents: DocumentStore): Promise<void> {
  const writes: DocumentWrite[] = []
  for (const stored of await documents.list(INDEX_KIND)) {
    const index = stored.body as RoomLogIndex
    if (!unfilled(index)) continue
    await restate(documents, index.roomId, index)
    if (index.last === undefined) continue
    writes.push({ kind: INDEX_KIND, id: index.roomId, body: index })
  }
  if (writes.length > 0) await documents.commit({ documents: writes })
}

/**
 * True when an index carries no line a connection can read whole: one written before the line
 * existed, or before the line recorded the message it came from (§11, §12).
 */
function unfilled(index: RoomLogIndex): boolean {
  if (index.segments.length === 0) return false
  const last = index.last
  return last === undefined || (last.preview !== undefined && last.messageId === undefined)
}

function byteLength(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8")
}
