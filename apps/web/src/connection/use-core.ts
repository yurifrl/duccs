import { useCallback, useEffect, useRef, useState } from "react"
import type { CommandName, CommandPayloads, WireEvent } from "@duck/contracts"

import { EMPTY_STORE, applyPatch, applySnapshot, type Store } from "../state/store"
import type { Launch } from "./launch"
import { openMock, type MockLink } from "./mock"
import { openLink, type Link, type LinkState, type Reply } from "./socket"

/**
 * Holds the one connection and the documents it delivered (§11). A snapshot
 * replaces the store and a patch merges into it; nothing is kept that the core
 * did not send, so a reconnect that re-reads a snapshot cannot drift. Every
 * action the interface takes is a command sent through `request` (§11).
 */
export interface Core {
  store: Store
  state: LinkState
  request<K extends CommandName>(command: K, payload: CommandPayloads[K]): Promise<Reply<K>>
  /** Only the mock answers this: a real core's watcher fires on its own (§4). */
  simulateSave?: (roomId: string) => void
}

export function useCore(launch: Launch): Core {
  const [store, setStore] = useState<Store>(EMPTY_STORE)
  const [state, setState] = useState<LinkState>("connecting")
  const link = useRef<Link | undefined>(undefined)
  const mock = useRef<MockLink | undefined>(undefined)

  useEffect(() => {
    const onEvent = (event: WireEvent) => {
      if (event.type === "snapshot") {
        setStore((held) => applySnapshot(event.payload, held))
      } else if (event.type === "patch") {
        setStore((held) => applyPatch(held, event.payload.changes))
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
      return current.request(command, payload)
    },
    [],
  )

  const simulateSave = useCallback((roomId: string) => {
    mock.current?.simulateSave(roomId)
  }, [])

  return { store, state, request, simulateSave: launch.mock ? simulateSave : undefined }
}
