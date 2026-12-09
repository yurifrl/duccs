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
  type RoomLogSegmentHeader,
  SEGMENT_MAX_BYTES,
  SEGMENT_MAX_MESSAGES,
  type Unread,
  UnreadSchema,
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
  /** Every message of a room, in post order, from `after` (exclusive) when given. */
  messages(roomId: string, options?: ReadOptions): Promise<Message[]>
  /** The room's segment headers and their message counts, and the room's last line (§11). */
  index(roomId: string): Promise<RoomLogIndex>
}

export function openRoomLog(options: RoomLogOptions): RoomLog {
  const { documents } = options
  const now = options.now ?? Date.now

  async function readIndex(roomId: string): Promise<RoomLogIndex> {
    const document = await documents.read(INDEX_KIND, roomId)
    if (document === undefined) return { roomId, segments: [] }
    const index = document.body as RoomLogIndex
    /*
     * An index written before the summary existed carries none. It is filled here, the first time
     * anything reads the room's index, rather than by a sweep of every room at start (§12).
     */
    if (index.last !== undefined || index.segments.length === 0) return index
    await restate(roomId, index)
    if (index.last === undefined) return index
    await documents.commit({ documents: [{ kind: INDEX_KIND, id: roomId, body: index }] })
    return index
  }

  async function readSegment(segment: SegmentHeader, roomId: string): Promise<SegmentBody> {
    const document = await documents.read(SEGMENT_KIND, segmentDocumentId(roomId, segment.index))
    if (document === undefined) {
      return { roomId, index: segment.index, messages: [] }
    }
    return document.body as SegmentBody
  }

  async function segmentsOf(roomId: string): Promise<SegmentBody[]> {
    const stored = await documents.list(SEGMENT_KIND)
    return stored
      .filter((document) => document.id.startsWith(`${roomId}:`))
      .map((document) => document.body as SegmentBody)
      .sort((a, b) => a.index - b.index)
  }

  /**
   * Rewrites the index's last line from the log's own messages (§6), reading segments newest first
   * and stopping at the first that holds a line, so a room whose tail is all cards costs only the
   * segments it must. `edited` is a segment changed in memory, whose stored body still holds the
   * message as it was before.
   */
  async function restate(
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
          : await readSegment(header, roomId)
      gathered.unshift(...segment.messages)
      last = roomLast(gathered)
      if (last?.preview !== undefined) break
    }
    if (last === undefined) delete index.last
    else index.last = last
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

  return {
    async append(input) {
      const at = input.at ?? now()
      const message = MessageSchema.parse({
        id: `msg_${randomUUID()}`,
        roomId: input.roomId,
        author: input.author,
        at,
        parts: input.parts,
        ...(input.threadRoot === undefined ? {} : { threadRoot: input.threadRoot }),
        ...(input.refs === undefined ? {} : { refs: input.refs }),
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
        segment = await readSegment(last, input.roomId)
      }

      segment.messages.push(message)
      header.count += 1
      header.bytes += byteLength(message)

      await restate(input.roomId, index, segment)

      const writes: DocumentWrite[] = [
        { kind: SEGMENT_KIND, id: segmentDocumentId(input.roomId, header.index), body: segment },
        { kind: INDEX_KIND, id: input.roomId, body: index },
      ]
      const raised =
        input.unreadTabs ?? (input.author === "you" ? [] : await options.tabIds?.(input.roomId))
      writes.push(...(await unreadWrites(input.roomId, at, raised)))

      await documents.commit({ documents: writes })
      return message
    },

    async update(input) {
      const index = await readIndex(input.roomId)
      for (const header of index.segments) {
        const segment = await readSegment(header, input.roomId)
        const at = segment.messages.findIndex((message) => message.id === input.messageId)
        if (at < 0) continue
        const before = segment.messages[at] as Message
        const after = MessageSchema.parse({ ...before, parts: input.parts })
        segment.messages[at] = after
        header.bytes += byteLength(after) - byteLength(before)
        await restate(input.roomId, index, segment)
        const writes: DocumentWrite[] = [
          { kind: SEGMENT_KIND, id: segmentDocumentId(input.roomId, header.index), body: segment },
          { kind: INDEX_KIND, id: input.roomId, body: index },
        ]
        writes.push(...(await unreadWrites(input.roomId, before.at, input.unreadTabs)))
        await documents.commit({ documents: writes })
        return after
      }
      return undefined
    },

    async remove(input) {
      const index = await readIndex(input.roomId)
      for (const header of index.segments) {
        const segment = await readSegment(header, input.roomId)
        const at = segment.messages.findIndex((message) => message.id === input.messageId)
        if (at < 0) continue
        const [gone] = segment.messages.splice(at, 1)
        if (gone === undefined) return false
        header.count -= 1
        header.bytes -= byteLength(gone)
        await restate(input.roomId, index, segment)
        await documents.commit({
          documents: [
            { kind: SEGMENT_KIND, id: segmentDocumentId(input.roomId, header.index), body: segment },
            { kind: INDEX_KIND, id: input.roomId, body: index },
          ],
        })
        return true
      }
      return false
    },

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

    index: readIndex,
  }
}

function byteLength(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8")
}
