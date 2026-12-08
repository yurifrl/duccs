import type { DocumentEnvelope } from "@duck/contracts"

/**
 * The kinds the shell paints for rooms a connection has not opened (§11): the room list, each
 * room's unread dot, and the segment headers and segments its count and preview line read. They
 * travel to every connection whatever room it holds open; every other room-scoped kind does not.
 */
const SHELL_WIDE_KINDS: Partial<Record<DocumentEnvelope["kind"], true>> = {
  room: true,
  unread: true,
  "room-log-index": true,
  "room-log-segment": true,
}

/**
 * What a connection holding `roomId` open may see of the document stream (§11): a document with no
 * `roomId` in its body belongs to no room, so every connection holds it; one that carries a
 * `roomId` belongs to that room, unless the shell paints it for every room. No room open means
 * everything.
 *
 * The snapshot and every patch ask this one question, so a client never receives a document its
 * own snapshot would not have carried.
 */
export function inRoom(document: DocumentEnvelope, roomId: string | undefined): boolean {
  if (roomId === undefined) return true
  if (SHELL_WIDE_KINDS[document.kind] === true) return true
  const body: unknown = document.body
  if (typeof body !== "object" || body === null || !("roomId" in body)) return true
  return body.roomId === roomId
}
