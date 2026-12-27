import { isClientDocument, type DocumentEnvelope } from "@duck/contracts"

/**
 * The kinds whose body names no room because they belong to none (§9, §11): the app's settings,
 * each duck's spec, memories and spend, and the library's skills, plugins and market catalog.
 * Every connection holds them whatever room it opened.
 */
const ROOMLESS_KINDS: Partial<Record<DocumentEnvelope["kind"], true>> = {
  "duck-spec": true,
  "duck-memory": true,
  "duck-budget": true,
  settings: true,
  workspaces: true,
  "library-file": true,
  skill: true,
  plugin: true,
  "market-catalog": true,
}

/**
 * The kinds the shell paints for rooms a connection has not opened (§11): the room list, each
 * room's unread dot, and the index whose count, last line and newest time the sidebar reads. They
 * travel to every connection whatever room it holds open; a room's messages reach only the
 * connection that opened it.
 */
const SHELL_WIDE_KINDS: Partial<Record<DocumentEnvelope["kind"], true>> = {
  room: true,
  unread: true,
  "room-log-index": true,
}

/**
 * What a connection holding `roomId` open may see of the document stream (§11): the kinds that
 * belong to no room and the kinds the shell paints for every room, then a document whose body
 * names the room it opened. A document whose body names no room any other way belongs to none it
 * may see. No room open means everything.
 *
 * The snapshot and every patch ask this one question, so a client never receives a document its
 * own snapshot would not have carried.
 */
export function inRoom(document: DocumentEnvelope, roomId: string | undefined): boolean {
  if (!isClientDocument(document)) return false
  if (roomId === undefined) return true
  if (ROOMLESS_KINDS[document.kind] === true) return true
  if (SHELL_WIDE_KINDS[document.kind] === true) return true
  const body: unknown = document.body
  if (typeof body !== "object" || body === null || !("roomId" in body)) return false
  return body.roomId === roomId
}
