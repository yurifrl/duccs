import { useCallback, useEffect, useRef, useState } from "react"
import type { CommandName, CommandPayloads, PluginViewRef, WireEvent } from "@duck/contracts"

import { EMPTY_LIVE, addPart, settle, turnEdge, type Live } from "../state/live"
import {
  EMPTY_STORE,
  applyPatch,
  applySnapshot,
  type SnapshotScope,
  type Store,
} from "../state/store"
import type { Launch } from "./launch"
import { openMock, type MockLink } from "./mock"
import { openLink, type Link, type LinkState, type Reply } from "./socket"

/**
 * Holds the one connection and the documents it delivered (§11). A snapshot
 * replaces the store and a patch merges into it; nothing is kept that the core
 * did not send, so a reconnect that re-reads a snapshot cannot drift. Every
 * action the interface takes is a command sent through `request` (§11).
 *
 * `live` is the one exception: a turn's parts arrive before its message is
 * logged, so they are held beside the documents and dropped the moment that
 * message lands (§6, §11). `views` is the snapshot's other header: the plugin
 * modules this build can import and the tab types each draws (§2, §6).
 */
export interface Core {
  store: Store
  live: Live
  views: readonly PluginViewRef[]
  state: LinkState
  request<K extends CommandName>(command: K, payload: CommandPayloads[K]): Promise<Reply<K>>
  /** Only the mock answers this: a real core's watcher fires on its own (§4). */
  simulateSave?: (roomId: string) => void
}

export function useCore(launch: Launch): Core {
  const [store, setStore] = useState<Store>(EMPTY_STORE)
  const [live, setLive] = useState<Live>(EMPTY_LIVE)
  const [views, setViews] = useState<readonly PluginViewRef[]>([])
  const [state, setState] = useState<LinkState>("connecting")
  // `room.open` answers with that room's own documents, which merge rather than
  // replace the store; every other snapshot is the whole project.
  const scope = useRef<SnapshotScope>("all")
  const link = useRef<Link | undefined>(undefined)
  const mock = useRef<MockLink | undefined>(undefined)

  useEffect(() => {
    const onEvent = (event: WireEvent) => {
      if (event.type === "snapshot") {
        const next = scope.current
        scope.current = "all"
        setStore((held) => applySnapshot(event.payload, held, next))
        setViews(event.payload.views)
        setLive(EMPTY_LIVE)
      } else if (event.type === "patch") {
        setStore((held) => applyPatch(held, event.payload.changes))
        setLive((held) => settle(held, event.payload.changes))
      } else if (event.type === "turn") {
        setLive((held) => turnEdge(held, event.payload, Date.now()))
      } else {
        setLive((held) => addPart(held, event.payload, Date.now()))
      }
    }
    const onState = (next: LinkState) => setState(next)

    const opened = launch.mock
      ? openMock(onEvent, onState)
      : openLink({ url: launch.socketUrl, token: launch.token, onEvent, onState })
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
      if (!current) {
        const offline = {
          ok: false as const,
          error: { code: "offline", message: "the core is not connected" },
        }
        return Promise.resolve<Reply<K>>(offline)
      }
      if (command === "room.open") scope.current = "room"
      return current.request(command, payload)
    },
    [],
  )

  const simulateSave = useCallback((roomId: string) => {
    mock.current?.simulateSave(roomId)
  }, [])

  return {
    store,
    live,
    views,
    state,
    request,
    simulateSave: launch.mock ? simulateSave : undefined,
  }
}
