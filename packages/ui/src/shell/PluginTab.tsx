import { PLUGIN_FILE_PATH } from "@duck/contracts"
import type { CommandName, CommandPayloads, CommandReplies, DuckSpec, EventName, EventPayloads, PluginView, PluginViewModule, PluginViewRef, RegisteredCapability, Room, Tab } from "@duck/contracts"
import { Component, createContext, useContext, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from "react"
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
  surfaceId?: string
  inline?: PluginView["inline"]
  send<K extends CommandName>(type: K, payload: CommandPayloads[K]): Promise<CommandReplies[K]>
  subscribe<K extends EventName>(event: K, handler: (payload: EventPayloads[K]) => void): () => void
}

/** The URL a plugin's prebuilt module is served at (§6): `PageServer.file`. */
export function viewModuleUrl(view: PluginViewRef): string {
  const params = new URLSearchParams()
  if (view.release) params.set("release", view.release)
  if (view.generation !== undefined) params.set("generation", String(view.generation))
  // Built-in views belong to the document's immutable release. Installed
  // overrides follow the host's live plugin route and registration generation.
  const route = `${PLUGIN_FILE_PATH}/${encodeURIComponent(view.pluginId)}/${view.path}`
  const base = view.origin === "bundled" && typeof document !== "undefined"
    ? document.querySelector<HTMLBaseElement>("base[href]")?.href
    : undefined
  const path = base ? new URL(route.slice(1), base).pathname : route
  return params.size ? path + "?" + params : path
}

/** Scope imports to the window's registration header, even when two windows share a page. */
export const PluginViews = createContext<{
  views: readonly PluginViewRef[]
  capabilities: readonly RegisteredCapability[]
}>({ views: [], capabilities: [] })

export function checkViewExports(
  view: PluginViewRef,
  capabilities: readonly RegisteredCapability[],
  module: PluginViewModule,
): void {
  const missing = new Set<string>()
  if (view.tabTypes.length && typeof module.default !== "function") missing.add("default")
  for (const capability of capabilities) {
    if (capability.pluginId !== view.pluginId) continue
    const declared = {
      settings: capability.settingsEditor ? [capability.settingsEditor] : [],
      panels: capability.panels?.map((panel) => panel.view) ?? [],
      editorExtensions: capability.editorExtensions ?? [],
    }
    for (const kind of Object.keys(declared) as Array<keyof typeof declared>) {
      const entries = module[kind]
      for (const key of declared[kind]) {
        if (!entries || !Object.hasOwn(entries, key) || typeof entries[key] !== "function") {
          missing.add(kind + "." + key)
        }
      }
    }
  }
  if (missing.size) throw new Error("Missing plugin exports " + [...missing].join(", "))
}

interface LoadedView {
  url: string
  module?: PluginViewModule
  signal?: AbortSignal
  error?: string
}

export function usePluginModule(owner: string | PluginViewRef | undefined): LoadedView {
  const { views, capabilities } = useContext(PluginViews)
  const view = typeof owner === "string" ? views.find((item) => item.pluginId === owner) : owner
  const url = view ? viewModuleUrl(view) : ""
  const [loaded, setLoaded] = useState<LoadedView>({ url: "" })
  // A generation identifies the entire declaration. New snapshots with the same
  // identity must leave mounted views, drafts and pending requests undisturbed.
  useEffect(() => {
    if (!view) return
    const controller = new AbortController()
    const { signal } = controller
    void import(/* @vite-ignore */ url)
      .then((module: PluginViewModule) => {
        if (signal.aborted) return
        checkViewExports(view, capabilities, module)
        setLoaded({ url, module, signal })
      })
      .catch((cause: unknown) => {
        if (!signal.aborted) setLoaded({ url, error: cause instanceof Error ? cause.message : String(cause) })
      })
    return () => controller.abort()
  }, [url])
  if (!view) return { url, error: "This plugin is unavailable." }
  return loaded.url === url && !loaded.signal?.aborted ? loaded : { url }
}

export function PluginTab({
  view,
  room,
  tab,
  ducks,
  pagesOrigin,
  surfaceId,
  inline,
  send,
  subscribe,
}: PluginTabProps) {
  const { url, module, error } = usePluginModule(view)
  const entry = module?.default

  const input = useMemo<PluginView>(
    () => ({
      pluginId: view.pluginId,
      room,
      tab,
      ducks,
      pagesOrigin,
      ...(inline ? { surfaceId: inline.surface.id, inline } : { surfaceId }),
      send,
      subscribe,
    }),
    [view.pluginId, room, tab, ducks, pagesOrigin, surfaceId, inline, send, subscribe],
  )

  if (error !== undefined) return <Note title="this view could not be drawn" line={error} />
  if (entry === undefined) return <Text>{module ? "View unavailable" : "Loading view…"}</Text>
  return (
    <View flex={inline ? undefined : 1} minHeight={0}>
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
export function Drawn<T>({ entry, input }: { entry: (input: T) => unknown; input: T }) {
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
