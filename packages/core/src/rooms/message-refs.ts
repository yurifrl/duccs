import type { MessageRef, StoredMessageRef } from "@duck/contracts"

export type RefKindName = MessageRef["kind"]
export type PostedRef<K extends RefKindName> = Extract<MessageRef, { kind: K }>
export type StoredRef<K extends RefKindName> = Extract<StoredMessageRef, { kind: K }>

/** Pins every ref of one kind that a message carries, in one call: one stored ref per posted ref, in order. */
export type RefKind<K extends RefKindName> =
  (roomId: string, refs: readonly PostedRef<K>[]) => Promise<StoredRef<K>[]>

/** For a kind whose posted ref already holds all the log keeps. */
export async function asPosted<Ref>(_roomId: string, refs: readonly Ref[]): Promise<Ref[]> {
  return [...refs]
}

/** What each kind of ref becomes in the log. A new kind does not compile until it is listed here. */
export function messageRefs(kinds: { readonly [K in RefKindName]: RefKind<K> }) {
  async function pinKind<K extends RefKindName>(kind: K, roomId: string, refs: readonly MessageRef[]) {
    const own = refs.filter((ref): ref is PostedRef<K> => ref.kind === kind)
    const stored = await kinds[kind](roomId, own)
    return own.map((ref, at): [MessageRef, StoredMessageRef] => [ref, stored[at]!])
  }

  /** The kinds do not depend on each other, so they are pinned together. The message keeps its order. */
  async function pin(roomId: string, refs: readonly MessageRef[]): Promise<StoredMessageRef[]> {
    const used = [...new Set(refs.map(({ kind }) => kind))]
    const pinned = new Map((await Promise.all(used.map((kind) => pinKind(kind, roomId, refs)))).flat())
    return refs.map((ref) => pinned.get(ref)!)
  }

  return { pin }
}
