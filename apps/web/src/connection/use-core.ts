import { useCallback, useEffect, useRef, useState } from "react"
import type {
  CommandName,
  CommandPayloads,
  CommandReplies,
  EventName,
  EventPayloads,
  PluginViewRef,
  PrivateEvent,
  OperationClient,
  WireEvent,
} from "@duck/contracts"

import { EMPTY_LIVE, addPart, settle, turnEdge, type Live } from "../state/live"
import {
  EMPTY_STORE,
  applyPatch,
  applySnapshot,
  type SnapshotHeader,
  type SnapshotScope,
  type Store,
} from "@duck/client"
import type { Launch } from "@duck/client"
import { openMock, type MockLink } from "./mock"
import { OFFLINE, openLink, type Link, type LinkState, type Reply } from "@duck/client"

/**
 * Holds the one connection and the documents it delivered (§11). A snapshot
 * replaces the store and a patch merges into it; nothing is kept that the core
 * did not send, so a reconnect that re-reads a snapshot cannot drift. Every
 * action the interface takes is a command sent through `request` (§11).
 *
 * `live` is the one exception: a turn's parts arrive before its message is
 * logged, so they are held beside the documents and dropped the moment that
 * message lands (§6, §11). `header` is the snapshot's other half: the plugin
 * modules this build can import and the tab types each draws, the capabilities a
 * duck's sheet offers and the renderers the host registered (§2, §6).
 */
export interface Core extends Pick<OperationClient, "invoke"> {
  onPrivate(pluginId: string, handler: (event: PrivateEvent) => void): () => void
  store: Store
  live: Live
  views: readonly PluginViewRef[]
  header: SnapshotHeader
  state: LinkState
  /** The core's own words for that state, when the link reported any (§11). */
  stateDetail?: string
  request<K extends CommandName>(command: K, payload: CommandPayloads[K]): Promise<Reply<K>>
  /**
   * Registers a handler for wire events. The cleanup function removes it.
   * A view plugin's subscribe is this function passed through (§2, §6).
   */
  subscribe<K extends EventName>(event: K, handler: (payload: EventPayloads[K]) => void): () => void
  /**
   * Sends a command and resolves with the reply payload directly, throwing
   * on error. This is the shape a plugin view's `send` expects (§2, §6).
   */
  send<K extends CommandName>(type: K, payload: CommandPayloads[K]): Promise<CommandReplies[K]>
  /** Only the mock answers this: a real core's watcher fires on its own (§4). */
  simulateSave?: (roomId: string) => void
}

export function useCore(launch: Launch): Core {
  const [store, setStore] = useState<Store>(EMPTY_STORE)
  const [live, setLive] = useState<Live>(EMPTY_LIVE)
  const [state, setState] = useState<LinkState>("connecting")
  const [stateDetail, setStateDetail] = useState<string | undefined>(undefined)
  // `room.open` answers with that room's own documents, which merge rather than
  // replace the store; every other snapshot is the whole project.
  const scope = useRef<SnapshotScope>("all")
  const link = useRef<(Link & Pick<OperationClient, "invoke">) | undefined>(undefined)
  const privateSubs = useRef(new Map<string, Set<(event: PrivateEvent) => void>>())
  const mock = useRef<MockLink | undefined>(undefined)
  const subs = useRef<Map<string, Set<(payload: unknown) => void>>>(new Map())
  // What a late subscriber missed: the last snapshot with every later document folded in, so a
  // plugin view mounted after the handshake still hears the documents that already arrived (§2, §6).
  const heard = useRef<EventPayloads["snapshot"] | undefined>(undefined)

  useEffect(() => {
    const onEvent = (event: WireEvent) => {
      if (event.type === "snapshot") {
        const next = event.payload.operations ? undefined : scope.current
        scope.current = "all"
        setStore((held) => applySnapshot(event.payload, held, next))
        setLive(EMPTY_LIVE)
      } else if (event.type === "patch") {
        setStore((held) => applyPatch(held, event.payload.changes, event.payload.registrations, event.payload.retires))
        setLive((held) => settle(held, event.payload.changes))
      } else if (event.type === "turn") {
        setLive((held) => turnEdge(held, event.payload, Date.now()))
      } else {
        setLive((held) => addPart(held, event.payload, Date.now()))
      }
      if (event.type === "snapshot") {
        heard.current =
          heard.current === undefined
            ? event.payload
            : { ...event.payload, documents: foldDocuments(heard.current.documents, event.payload.documents) }
      } else if (event.type === "patch" && heard.current !== undefined) {
        const next = event.payload.registrations
        heard.current = {
          ...heard.current,
          ...((next?.generation ?? 0) > (heard.current.generation ?? 0) ? next : undefined),
          documents: foldDocuments(heard.current.documents.filter((doc) => !event.payload.retires?.some((item) => item.kind === doc.kind && item.id === doc.id)), event.payload.changes),
        }
      }
      // Notify event subscribers after state is updated.
      const handlers = subs.current.get(event.type)
      if (handlers !== undefined) {
        for (const handler of handlers) handler(event.payload)
      }
    }
    const onState = (next: LinkState, detail?: string) => {
      setState(next)
      setStateDetail(detail)
    }

    const onPrivate = (event: PrivateEvent) => {
      for (const handler of privateSubs.current.get(event.pluginId) ?? []) handler(event)
    }
    const opened = launch.mock
      ? openMock(onEvent, onState)
      : openLink({ url: launch.socketUrl, token: launch.token, onEvent, onState, onPrivate })
    link.current = opened
    mock.current = launch.mock ? (opened as MockLink) : undefined
    return () => {
      link.current = undefined
      mock.current = undefined
      opened.close()
    }
  }, [launch])

  const request = useCallback(
    <K extends CommandName>(command: K, payload: CommandPayloads[K]) => {
      const current = link.current
      if (!current) return Promise.resolve<Reply<K>>({ ok: false, error: OFFLINE })
      if (command === "room.open") scope.current = "room"
      return current.request(command, payload)
    },
    [],
  )

  const invoke = useCallback<Core["invoke"]>((id, input, signal) =>
    link.current?.invoke(id, input, signal) ?? Promise.resolve({ ok: false, error: OFFLINE }), [])

  const onPrivate = useCallback<Core["onPrivate"]>((pluginId, handler) => {
    const current = privateSubs.current
    const handlers = current.get(pluginId) ?? new Set()
    current.set(pluginId, handlers)
    handlers.add(handler)
    return () => {
      handlers.delete(handler)
      if (!handlers.size) current.delete(pluginId)
    }
  }, [])

  const subscribe = useCallback(
    <K extends EventName>(event: K, handler: (payload: EventPayloads[K]) => void): (() => void) => {
      const current = subs.current.get(event)
      if (current === undefined) {
        const set = new Set<(payload: unknown) => void>()
        set.add(handler as (payload: unknown) => void)
        subs.current.set(event, set)
      } else {
        current.add(handler as (payload: unknown) => void)
      }
      // A snapshot subscriber is caught up at once; it arrives after `subscribe` returns, as a
      // snapshot from the socket would.
      if (event === "snapshot") {
        queueMicrotask(() => {
          const caught = heard.current
          if (caught !== undefined && subs.current.get(event)?.has(handler as (payload: unknown) => void)) {
            ;(handler as (payload: EventPayloads["snapshot"]) => void)(caught)
          }
        })
      }
      return () => {
        const entry = subs.current.get(event)
        if (entry) entry.delete(handler as (payload: unknown) => void)
      }
    },
    [],
  )

  const send = useCallback(
    <K extends CommandName>(type: K, payload: CommandPayloads[K]): Promise<CommandReplies[K]> => {
      return request(type, payload).then((reply) => {
        if (!reply.ok) throw new Error(reply.error.message)
        return reply.payload
      })
    },
    [request],
  )

  const simulateSave = useCallback((roomId: string) => {
    mock.current?.simulateSave(roomId)
  }, [])

  return {
    store,
    live,
    views: store.header.views,
    header: store.header,
    state,
    stateDetail,
    request,
    invoke,
    onPrivate,
    subscribe,
    send,
    simulateSave: launch.mock ? simulateSave : undefined,
  }
}

/** The newest body per document, keeping first-seen order: a later one replaces the one it supersedes. */
function foldDocuments<D extends { kind: string; id: string }>(held: readonly D[], next: readonly D[]): D[] {
  const byKey = new Map<string, D>()
  for (const document of held) byKey.set(`${document.kind}\u0000${document.id}`, document)
  for (const document of next) byKey.set(`${document.kind}\u0000${document.id}`, document)
  return [...byKey.values()]
}
