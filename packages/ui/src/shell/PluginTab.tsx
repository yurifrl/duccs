import { PLUGIN_FILE_PATH } from "@duck/contracts"
import type { CommandName, CommandPayloads, CommandReplies, DuckSpec, EventName, EventPayloads, PluginView, PluginViewRef, Room, Tab } from "@duck/contracts"
import { Component, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from "react"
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
  /**
   * The pages listener's address (§6, §11): a view that frames a page builds its
   * address here, because the frame is the client's and the address is the core's
   * to name. Left out when the launch URL names none, and then a page cannot be
   * drawn — never the app's own origin.
   */
  pagesOrigin?: string
  /** Names the one surface to draw: set for a surface placed inline in a message (§6). */
  surfaceId?: string
  send<K extends CommandName>(type: K, payload: CommandPayloads[K]): Promise<CommandReplies[K]>
  subscribe<K extends EventName>(event: K, handler: (payload: EventPayloads[K]) => void): () => void
}

/** The URL a plugin's prebuilt module is served at (§6): `PageServer.file`. */
export function viewModuleUrl(view: PluginViewRef): string {
  return `${PLUGIN_FILE_PATH}/${view.pluginId}/${view.path}`
}

type ViewEntry = (input: PluginView) => unknown

export function PluginTab({
  view,
  room,
  tab,
  ducks,
  pagesOrigin,
  surfaceId,
  send,
  subscribe,
}: PluginTabProps) {
  const [entry, setEntry] = useState<ViewEntry | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const url = viewModuleUrl(view)

  // The module is imported once per URL, not once per store change: its component keeps its state
  // while the room, the roster and the tab it is handed move on.
  useEffect(() => {
    let live = true
    setEntry(undefined)
    setError(undefined)
    // The module is built by its plugin and served from the core, so its URL is
    // not a dependency Vite may rewrite; `@vite-ignore` keeps it untouched.
    void import(/* @vite-ignore */ url)
      .then((module: { default?: unknown }) => {
        if (!live) return
        if (typeof module.default !== "function") {
          setError("this plugin's view has no default export")
          return
        }
        const found = module.default as ViewEntry
        setEntry(() => found)
      })
      .catch((cause: unknown) => {
        if (live) setError(cause instanceof Error ? cause.message : String(cause))
      })
    return () => {
      live = false
    }
  }, [url])

  const input = useMemo<PluginView>(
    () => ({
      pluginId: view.pluginId,
      room,
      tab,
      ducks,
      pagesOrigin,
      ...(surfaceId === undefined ? {} : { surfaceId }),
      send,
      subscribe,
    }),
    [view.pluginId, room, tab, ducks, pagesOrigin, surfaceId, send, subscribe],
  )

  if (error !== undefined) return <Note title="this view could not be drawn" line={error} />
  if (entry === undefined) return null
  return (
    <View flex={1} minHeight={0}>
      <ViewBoundary key={url}>
        <Drawn entry={entry} input={input} />
      </ViewBoundary>
    </View>
  )
}

/**
 * Calls a plugin's view entry inside a component (§2, §6), so an entry written as a hook-using
 * function works the same as one that returns an element. An entry may answer with something
 * React draws, a DOM element it built itself, or a function that undoes what it mounted.
 */
function Drawn({ entry, input }: { entry: ViewEntry; input: PluginView }) {
  const result = entry(input)
  const host = useRef<HTMLDivElement | null>(null)
  const element = typeof Element !== "undefined" && result instanceof Element ? result : undefined
  const undo = typeof result === "function" ? (result as () => void) : undefined

  useEffect(() => {
    if (element === undefined || host.current === null) return
    host.current.append(element)
    return () => element.remove()
  }, [element])
  useEffect(() => undo, [undo])

  if (element !== undefined) {
    return (
      <View
        flex={1}
        minHeight={0}
        ref={(node) => {
          host.current = node as HTMLDivElement | null
        }}
      />
    )
  }
  return undo === undefined ? (result as ReactNode) : null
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

/**
 * What the boundary writes to the log when it catches (§F18): the note on screen says the view
 * failed, and this line is the one place the error itself survives — React's own report is
 * stripped from a production build, so a view that throws would otherwise leave no trace.
 */
export const VIEW_CAUGHT_LOG = "a plugin view threw while drawing"

/** Catches a plugin module that throws while rendering, so the shell stays up. */
export class ViewBoundary extends Component<{ children: ReactNode }, { failure?: string }> {
  state: { failure?: string } = {}

  static getDerivedStateFromError(cause: unknown): { failure: string } {
    return { failure: cause instanceof Error ? cause.message : String(cause) }
  }

  componentDidCatch(cause: unknown, info: ErrorInfo) {
    console.error(VIEW_CAUGHT_LOG, cause, info.componentStack)
  }

  render() {
    if (this.state.failure !== undefined) return <Note title="this view could not be drawn" line={this.state.failure} />
    return this.props.children
  }
}
