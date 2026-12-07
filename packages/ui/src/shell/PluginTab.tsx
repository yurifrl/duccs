import { PLUGIN_FILE_PATH } from "@duck/contracts"
import type { CommandName, CommandPayloads, CommandReplies, DuckSpec, EventName, EventPayloads, PluginView, PluginViewRef, Room, Tab } from "@duck/contracts"
import { Component, useEffect, useRef, useState, type ReactNode } from "react"
import { Text, View } from "tamagui"

import { palette } from "../theme"

/**
 * A tab drawn by a plugin's own view module (§2, §6). The core lists those
 * modules in the snapshot's `views`; the client imports the one whose
 * `tabTypes` names this tab and hands it the room, the tab, the roster and the
 * wire — nothing else. A module that throws is caught here, so one broken
 * plugin costs its own tab and not the room.
 */
export interface PluginTabProps {
  view: PluginViewRef
  room: Room
  tab: Tab
  ducks: DuckSpec[]
  send<K extends CommandName>(type: K, payload: CommandPayloads[K]): Promise<CommandReplies[K]>
  subscribe<K extends EventName>(event: K, handler: (payload: EventPayloads[K]) => void): () => void
}

/** The URL a plugin's prebuilt module is served at (§6): `PageServer.file`. */
export function viewModuleUrl(view: PluginViewRef): string {
  return `${PLUGIN_FILE_PATH}/${view.pluginId}/${view.path}`
}

export function PluginTab({ view, room, tab, ducks, send, subscribe }: PluginTabProps) {
  const [drawn, setDrawn] = useState<ReactNode>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const host = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let live = true
    let cleanup: (() => void) | undefined
    setDrawn(undefined)
    setError(undefined)
    // The module is built by its plugin and served from the core, so its URL is
    // not a dependency Vite may rewrite; `@vite-ignore` keeps it untouched.
    void import(/* @vite-ignore */ viewModuleUrl(view))
      .then((module: { default?: (input: PluginView) => unknown }) => {
        if (!live) return
        if (typeof module.default !== "function") {
          setError("this plugin's view has no default export")
          return
        }
        const input: PluginView = { pluginId: view.pluginId, room, tab, ducks, send, subscribe }
        const result = module.default(input)
        if (result instanceof Element) {
          if (host.current === null) return
          host.current.append(result)
          cleanup = () => result.remove()
          return
        }
        if (typeof result === "function") {
          cleanup = result as () => void
          return
        }
        setDrawn(result as ReactNode)
      })
      .catch((cause: unknown) => {
        if (live) setError(cause instanceof Error ? cause.message : String(cause))
      })
    return () => {
      live = false
      cleanup?.()
    }
  }, [view, room, tab, ducks, send, subscribe])

  if (error !== undefined) {
    return (
      <Note title="this view could not be drawn" line={error} />
    )
  }
  return (
    <View flex={1} minHeight={0}>
      {drawn}
      <View
        flex={1}
        minHeight={0}
        ref={(node) => {
          host.current = node as HTMLDivElement | null
        }}
      />
    </View>
  )
}

function Note({ title, line }: { title: string; line: string }) {
  return (
    <View
      borderWidth={1}
      borderColor={palette.warnLine}
      borderStyle="dashed"
      borderRadius={9}
      backgroundColor={palette.warnBg}
      paddingHorizontal={12}
      paddingVertical={10}
    >
      <Text fontFamily="mono" fontSize={9.5} letterSpacing={0.57} textTransform="uppercase" color={palette.warnFg}>
        {title}
      </Text>
      <Text marginTop={6} fontFamily="sans" fontSize={12.5} lineHeight="19px" color={palette.slate}>
        {line}
      </Text>
    </View>
  )
}

/** Catches a plugin module that throws while rendering, so the shell stays up. */
export class ViewBoundary extends Component<{ children: ReactNode }, { failure?: string }> {
  state: { failure?: string } = {}

  static getDerivedStateFromError(cause: unknown): { failure: string } {
    return { failure: cause instanceof Error ? cause.message : String(cause) }
  }

  render() {
    if (this.state.failure !== undefined) return <Note title="this view could not be drawn" line={this.state.failure} />
    return this.props.children
  }
}
