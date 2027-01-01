import { randomUUID } from "node:crypto"

import {
  type CommandPayloads,
  type DeliveryStatus,
  type MessageReservation,
  type QuerySummary,
  ReviewInputSchema,
  type ReviewPort,
  type DocumentWrite,
  type Message,
  type MessageAuthor,
  type MessagePart,
  MessageSchema,
  messageDigest,
  type MessageRef,
  type RoomLogIndexBody,
  type RoomLogLast,
  roomLast,
  roomLine,
  type RoomLogSegmentHeader,
  SEGMENT_MAX_BYTES,
  SEGMENT_MAX_MESSAGES,
  type StoredMessageRef,
  SYSTEM_AUTHOR,
  type Unread,
  UnreadSchema,
  YOU_AUTHOR,
} from "@duck/contracts"

import { CommandError } from "../client/commands"
import type { DocumentStore } from "../storage/documents"
import { reviewIndex } from "./reviews"
import { createWriteOrder } from "../storage/write-order"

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

/** The document id of one unread mark: a tab's, or the chat's own. */
export function unreadDocumentId(roomId: string, markId: string): string {
  return `${roomId}:${markId}`
}

export interface AppendMessageInput {
  roomId: string
  author: MessageAuthor
  parts: MessagePart[]
  threadRoot?: string
  logEpoch?: number
  answerTo?: DeliveryTarget
  /** Check after waiting for the writer, before publication. */
  authorize?: () => Promise<void>
  refs?: StoredMessageRef[]
  /** The engine span of the turn that wrote it (§5). */
  turn?: Message["turn"]
  /** Epoch ms; the store's clock by default. */
  at?: number
  /** The unread marks this message raises: tab ids, and the chat's own (§4). */
  unreadMarks?: readonly string[]
}

export interface RoomLogOptions {
  documents: DocumentStore
  now?: () => number
  /**
   * The marks of one room, the chat's and each tab's, so a message a duck wrote
   * raises them in the same commit (§4). A message you wrote raises none.
   */
  markIds?: (roomId: string) => Promise<readonly string[]>
}

export type ReadOptions = Omit<CommandPayloads["message.list"], "roomId">

/** One message rewritten in place: how a `running` card becomes its result (§4). */
export interface UpdateMessageInput {
  roomId: string
  messageId: string
  parts: MessagePart[]
  unreadMarks?: readonly string[]
}

/** One message taken back out of the log: how a running card is dropped (§4 step 6). */
export interface RemoveMessageInput {
  roomId: string
  messageId: string
}

export interface DeliveryTarget {
  actions?: QuerySummary[]
  messageId: string
  duckId: string
}

interface PostInput {
  payload: CommandPayloads["message.post"]
  /** Makes the refs a client sent into what the log keeps. A retry of a stored post does not ask again. */
  prepareRefs(roomId: string, refs: MessageRef[]): Promise<StoredMessageRef[]>
  recipients(message: Message): readonly string[]
  reserve?(recipients: readonly string[]): Promise<MessageReservation | undefined>
}

interface PostResult {
  message: Message
  fresh: boolean
  reservation?: MessageReservation
}

export interface RoomLog {
  /** Local-author post, including optional receipt and pending delivery records. */
  post(input: PostInput): Promise<PostResult>
  review: ReviewPort["append"]
  epoch(roomId: string): Promise<number>
  /**
   * Rebuild the receipt lookup before accepting clients. A delivery `waits` names never started and
   * will be answered now, so it is pending again; any other unfinished one ended with the process.
   */
  recover(waits?: (messageId: string, duckId: string) => boolean): Promise<void>
  settle(roomId: string, target: DeliveryTarget, status: Exclude<DeliveryStatus, "pending" | "replied">): Promise<boolean>
  append(input: AppendMessageInput): Promise<Message>
  /** Rewrites one message's parts in its own segment; `undefined` when it is not there. */
  update(input: UpdateMessageInput): Promise<Message | undefined>
  /** Takes one message out of its segment; `false` when it is not there. */
  remove(input: RemoveMessageInput): Promise<boolean>
  /**
   * Takes every message out of a room's log, in one commit; the next message starts it anew. Answers
   * the refs the messages held, so the caller can remove what only they named.
   */
  clear(roomId: string): Promise<StoredMessageRef[]>
  /** Capture the page and delivery epoch in one turn with this room's writes. */
  page(roomId: string, options: ReadOptions): Promise<{ messages: Message[]; logEpoch: number }>
  /** Messages of a room in post order. Both cursors are exclusive. */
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
      .map((document) => document.body as SegmentBody)
      .filter((segment) => segment.roomId === roomId)
      .sort((a, b) => a.index - b.index)
  }

  /** The unread marks one message raises, in the same commit as the message (§4). */
  async function unreadWrites(
    roomId: string,
    at: number,
    markIds: readonly string[] | undefined,
  ): Promise<DocumentWrite[]> {
    const writes: DocumentWrite[] = []
    for (const markId of markIds ?? []) {
      const unread: Unread = UnreadSchema.parse({ roomId, tabId: markId, at })
      writes.push({ kind: "unread", id: unreadDocumentId(roomId, markId), body: unread })
    }
    return writes
  }

  // Each append or edit reads and replaces the room's index and segment together.
  const inTurn = createWriteOrder()

  // A receipt points into its own log segment. It is rebuilt from committed messages on startup.
  const receipts = new Map<string, Map<string, number>>()
  const serialSend = createWriteOrder()
  const reviews = new Map<string, ReturnType<typeof reviewIndex>>()

  async function epoch(roomId: string): Promise<number> {
    return (await readIndex(roomId)).logEpoch ?? 0
  }

  function checkEpoch(index: RoomLogIndex, expected: number | undefined): void {
    if (expected !== undefined && (index.logEpoch ?? 0) !== expected) {
      throw new CommandError("stale", "This chat was cleared. Review the draft before sending again.")
    }
  }

  async function locate(index: RoomLogIndex, messageId: string, current?: SegmentBody) {
    for (const header of [...index.segments].reverse()) {
      const segment = header.index === current?.index
        ? current
        : await readSegment(documents, header, index.roomId)
      const message = segment.messages.find((item) => item.id === messageId && item.roomId === index.roomId)
      if (message) return { message, segment, header }
    }
    return undefined
  }

  /** Use the segment counts so a refresh reads only the requested window of this room. */
  async function page(roomId: string, { before, after, tail, limit = Infinity }: ReadOptions) {
    const index = await readIndex(roomId)
    const cursor = before ?? after
    const anchor = cursor === undefined ? undefined : await locate(index, cursor)
    if (cursor !== undefined && !anchor) throw new CommandError("conflict", "Message history changed. Refresh the room.")
    let total = 0
    let position = 0
    const segments = index.segments.map(header => {
      const start = total
      total += header.count
      if (header === anchor?.header) position = start + anchor.segment.messages.indexOf(anchor.message)
      return { header, start, end: total }
    })
    const backwards = tail || before !== undefined
    const edge = tail ? total : position + (after === undefined ? 0 : 1)
    const from = backwards ? Math.max(0, edge - limit) : edge
    const until = backwards ? edge : edge + limit
    const selected = segments.filter(({ start, end }) => start < until && end > from)
    const blocks = await Promise.all(selected.map(async ({ header, start }) => {
      const block = header === anchor?.header ? anchor.segment : await readSegment(documents, header, roomId)
      return block.messages.slice(Math.max(0, from - start), until - start)
    }))
    return { messages: blocks.flat(), logEpoch: index.logEpoch ?? 0 }
  }

  async function rootOf(index: RoomLogIndex, id: string): Promise<string> {
    const parent = (await locate(index, id))?.message
    const root = parent?.threadRoot ? (await locate(index, parent.threadRoot))?.message : parent
    if (!root || root.threadRoot !== undefined) throw new CommandError("stale", "This thread no longer exists.")
    return root.id
  }

  function segmentWrite(segment: SegmentBody): DocumentWrite {
    return { kind: SEGMENT_KIND, id: segmentDocumentId(segment.roomId, segment.index), body: segment }
  }

  /** A reply mutates its question in the very same in-memory segment if the log has not rolled. */
  async function complete(
    index: RoomLogIndex,
    target: DeliveryTarget,
    status: Exclude<DeliveryStatus, "pending">,
    reply?: { id: string; segment: SegmentBody },
  ): Promise<SegmentBody | undefined> {
    const found = await locate(index, target.messageId, reply?.segment)
    const delivery = found?.message.deliveries?.find((d) => d.duckId === target.duckId)
    if (!found || delivery?.status !== "pending") return
    const before = byteLength(found.message)
    delivery.status = status
    if (target.actions?.length) delivery.actions = target.actions
    if (reply) delivery.replyId = reply.id
    found.header.bytes += byteLength(found.message) - before
    return found.segment
  }

  async function append(input: AppendMessageInput, posted?: Message): Promise<Message> {
    const index = await readIndex(input.roomId)
    checkEpoch(index, input.logEpoch)
    const message = posted ?? newMessage(input)
    if (message.threadRoot !== undefined) message.threadRoot = await rootOf(index, message.threadRoot)
    const last = index.segments.at(-1)
    let header: SegmentHeader
    let segment: SegmentBody

    if (!last || last.count >= SEGMENT_MAX_MESSAGES || last.bytes >= SEGMENT_MAX_BYTES) {
      header = { index: (last?.index ?? 0) + 1, count: 0, bytes: 0 }
      segment = { roomId: input.roomId, index: header.index, messages: [] }
      index.segments.push(header)
    } else {
      header = last
      segment = await readSegment(documents, last, input.roomId)
    }

    const writes: DocumentWrite[] = []
    if (input.answerTo) {
      const question = await complete(index, input.answerTo, "replied", { id: message.id, segment })
      if (!question) throw new CommandError("stale", "This question is no longer pending.")
      if (question !== segment) writes.push(segmentWrite(question))
    }
    segment.messages.push(message)
    header.count += 1
    header.bytes += byteLength(message)
    index.last = summaryAfter(index.last, message)
    writes.push(segmentWrite(segment), { kind: INDEX_KIND, id: input.roomId, body: index })
    const raised = input.unreadMarks ?? (input.author === YOU_AUTHOR ? [] : await options.markIds?.(input.roomId))
    writes.push(...(await unreadWrites(input.roomId, message.at, raised)))
    await input.authorize?.()
    await documents.commit({ documents: writes })
    if (message.receipt) receipts.get(input.roomId)?.set(message.receipt.sendId, segment.index)
    return message
  }

  function newMessage(input: AppendMessageInput): Message {
    return MessageSchema.parse({
      id: `msg_${randomUUID()}`,
      roomId: input.roomId,
      author: input.author,
      at: input.at ?? now(),
      parts: input.parts,
      ...(input.threadRoot === undefined ? {} : { threadRoot: input.threadRoot }),
      ...(input.refs === undefined ? {} : { refs: input.refs }),
      ...(input.turn === undefined ? {} : { turn: input.turn }),
    })
  }

  function remember(roomId: string, segments: SegmentBody[]): Map<string, number> {
    const entries = new Map<string, number>()
    const review = reviewIndex()
    reviews.set(roomId, review)
    for (const segment of [...segments].sort((a, b) => a.index - b.index)) {
      for (const message of segment.messages) {
        if (message.roomId !== roomId) continue
        if (message.review) review.record(message)
        if (message.author === YOU_AUTHOR && message.receipt) entries.set(message.receipt.sendId, segment.index)
      }
    }
    receipts.set(roomId, entries)
    return entries
  }

  async function recover(waits: (messageId: string, duckId: string) => boolean = () => false): Promise<void> {
    const rooms = new Map<string, SegmentBody[]>()
    for (const stored of await documents.list(SEGMENT_KIND)) {
      const segment = stored.body as SegmentBody
      const room = rooms.get(segment.roomId) ?? []
      room.push(segment)
      rooms.set(segment.roomId, room)
    }
    await Promise.all([...rooms].map(async ([roomId, segments]) => {
      remember(roomId, segments)
      // What a restart changes: a pending delivery that will not run, and one that was marked
      // interrupted as the app closed but never started, which runs now.
      const after = (message: Message, delivery: { duckId: string; status: DeliveryStatus }): DeliveryStatus =>
        delivery.status !== "pending" && delivery.status !== "interrupted" ? delivery.status
          : waits(message.id, delivery.duckId) ? "pending" : "interrupted"
      const changed = segments.filter((segment) => segment.messages.some((message) =>
        message.deliveries?.some((delivery) => after(message, delivery) !== delivery.status)))
      if (!changed.length) return
      const index = await readIndex(roomId)
      for (const segment of changed) {
        const header = index.segments.find((item) => item.index === segment.index)
        if (!header) continue
        for (const message of segment.messages) {
          const before = byteLength(message)
          for (const delivery of message.deliveries ?? []) delivery.status = after(message, delivery)
          header.bytes += byteLength(message) - before
        }
      }
      await documents.write([...changed.map(segmentWrite), { kind: INDEX_KIND, id: roomId, body: index }])
    }))
  }

  function post(input: PostInput): Promise<PostResult> {
    const { roomId, sendId, logEpoch, contextId, text, threadRoot, refs } = input.payload
    const body: AppendMessageInput = {
      roomId, author: YOU_AUTHOR, parts: [{ type: "text", text }], threadRoot, logEpoch,
    }
    async function prepare() {
      if (refs) body.refs = await input.prepareRefs(roomId, refs)
    }
    if (sendId === undefined || logEpoch === undefined) {
      return inTurn([roomId], async () => {
        await prepare()
        return { message: await append(body), fresh: true }
      })
    }

    // Only concurrent retries of this send wait on a reservation. A browser never holds the log writer.
    return serialSend([JSON.stringify([roomId, logEpoch, sendId])], async () => {
      const digest = await messageDigest(input.payload)
      const prior = await inTurn([roomId], async () => {
        const index = await readIndex(roomId)
        checkEpoch(index, logEpoch)
        const lookup = receipts.get(roomId) ?? remember(roomId, await segmentsOf(roomId))
        const number = lookup.get(sendId)
        if (number === undefined) return
        const header = index.segments.find((entry) => entry.index === number)
        const segment = header && await readSegment(documents, header, roomId)
        const message = segment?.messages.find((item) =>
          item.author === YOU_AUTHOR && item.receipt?.logEpoch === logEpoch && item.receipt.sendId === sendId)
        if (!message || message.receipt?.digest !== digest) {
          throw new CommandError("conflict", "This send ID already belongs to a different message.")
        }
        return message
      })
      if (prior) return { message: prior, fresh: false }

      await prepare()
      const message = newMessage(body)
      const recipients = [...new Set(input.recipients(message))]
      message.receipt = { sendId, logEpoch, digest }
      message.deliveries = recipients.map((duckId) => ({ duckId, status: "pending" }))
      const reservation = contextId === undefined ? undefined : await input.reserve?.(recipients)
      if (contextId !== undefined && !reservation) {
        throw new CommandError("unavailable", "The captured context is no longer available.")
      }
      try {
        await inTurn([roomId], () => append(body, message))
      } catch (error) {
        reservation?.release()
        throw error
      }
      return { message, fresh: true, reservation }
    })
  }

  return {
    append: (input) => inTurn([input.roomId], () => append(input)),
    review: (input, author) => inTurn([input.roomId], async () => {
      const parsed = ReviewInputSchema.safeParse(input)
      if (!parsed.success) throw new CommandError("invalid", "Invalid review action.")
      const { roomId, logEpoch } = parsed.data
      checkEpoch(await readIndex(roomId), logEpoch)
      if (!reviews.has(roomId)) remember(roomId, await segmentsOf(roomId))
      return reviews.get(roomId)!.publish(parsed.data, author, newMessage, append)
    }),
    post,
    epoch,
    recover,
    settle: (roomId, target, status) => inTurn([roomId], async () => {
      const index = await readIndex(roomId)
      const segment = await complete(index, target, status)
      if (!segment) return false
      await documents.write([segmentWrite(segment), { kind: INDEX_KIND, id: roomId, body: index }])
      return true
    }),

    update: (input) => inTurn([input.roomId], async () => {
      const index = await readIndex(input.roomId)
      for (const header of [...index.segments].reverse()) {
        const segment = await readSegment(documents, header, input.roomId)
        const at = segment.messages.findIndex((message) => message.id === input.messageId)
        if (at < 0) continue
        const before = segment.messages[at] as Message
        if (before.review || before.receipt) return undefined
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
        writes.push(...(await unreadWrites(input.roomId, before.at, input.unreadMarks)))
        await documents.commit({ documents: writes })
        return after
      }
      return undefined
    }),

    remove: (input) => inTurn([input.roomId], async () => {
      const index = await readIndex(input.roomId)
      for (const header of [...index.segments].reverse()) {
        const segment = await readSegment(documents, header, input.roomId)
        const at = segment.messages.findIndex((message) => message.id === input.messageId)
        if (at < 0) continue
        if (segment.messages[at]?.receipt || segment.messages[at]?.review) return false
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

    clear: (roomId) => inTurn([roomId], async () => {
      // A document is never deleted, so each segment is written back empty and the index names
      // none: the log reads as empty, and the next message opens segment one again.
      const segments = await segmentsOf(roomId)
      const writes: DocumentWrite[] = segments.map((segment) => ({
        kind: SEGMENT_KIND,
        id: segmentDocumentId(roomId, segment.index),
        body: { roomId, index: segment.index, messages: [] } satisfies SegmentBody,
      }))
      const index: RoomLogIndex = { roomId, segments: [], logEpoch: (await epoch(roomId)) + 1 }
      await documents.write([...writes, { kind: INDEX_KIND, id: roomId, body: index }])
      receipts.delete(roomId)
      reviews.delete(roomId)
      return segments.flatMap((segment) => segment.messages.flatMap((message) => message.refs ?? []))
    }),

    page: (roomId, options) => inTurn([roomId], () => page(roomId, options)),
    messages: async (roomId, options = {}) => (await page(roomId, options)).messages,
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
