import { lazy, Suspense } from "react"
import { ChatDock, type DockPanel } from "./ChatDock"
import { collapsePanel, useRoomLayout } from "./dock-layout"
import "./workspace.css"
import { usePluginWorkspace } from "./PluginWorkspace"
import { useFiles } from "./files/use-files"
import { useWorkspaces } from "./files/use-workspaces"
import "./files/workspaces.css"
import { type DirectoryPage, Pages, PagesMenu } from "./Pages"
import type {
  ChangeRecord,
  CommandPayloads,
  DebugSnapshot,
  DuckSpec,
  MarketEntry, MarketInspection,
  MarketQuery,
  MarketTarget,
  Message,
  MessagePart,
  PluginViewRef,
  ReactionRecord,
  ReplayResult,
  ReplyError,
  ResolvedPrompt,
  Room,
  SaveTargetInfo,
  Settings,
  SettingsKeyWrite,
  Surface,
  Tab,
  WatchTree,
} from "@duck/contracts"
import {
  type CustomAgent,
  type FoundProvider,
  FILES_TAB_TYPE,
  isChannelTab,
  isEnabled,
  MODEL_DRIVER_ID,
  type ModelRef,
  pickableProviders,
  reviewStates,
  type ProviderCatalog,
  type ProviderEntry,
  type RegistryEntry,
  tabTypeOf,
  YOU_AUTHOR,
} from "@duck/contracts"
import type { PluginTabProps } from "@duck/ui"
import {
  authorOf,
  type ChannelDuck,
  ChannelDucks,
  clock,
  Composer,
  CreateChannel,
  CustomAgentDialog,
  DebugDot,
  type DebugView,
  DebugWorkspace,
  type DuckDraft,
  DuckSheet,
  EmptyState,
  BrowseFiles,
  type FindSurfaceFn,
  InlineSurface,
  LibraryPane,
  marketCountsOf,
  type MarketListKind,
  MarketPane,
  Message as MessageRow,
  Markdown,
  PageHero,
  PluginTab,
  PluginViews,
  pageGutter,
  palette,
  ProvidersPane,
  Rail,
  type RailSection,
  type RequestFn,
  RoomHeader,
  PanelToggle,
  type RoomTab,
  SettingsPane,
  Sidebar,
  type SidebarDuck,
  type SidebarRoom,
  SurfaceFrame,
  type TabStatus,
  TabStrip,
  ThinkingLine,
  Text,
  THREAD_PANEL_WIDTH,
  ThreadPanel,
  useMedia,
  type ThreadReply,
  tintOf,
  useSurface,
  View,
  ViewBoundary,
  Workshop,
  UnsavedDuckChangesDialog,
} from "@duck/ui"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

import { readLaunch } from "@duck/client"
import { useCore } from "./connection/use-core"
import { ContextChip } from "./state/ContextChip"
import { useMessageDrafts } from "./state/drafts"
import { type LiveTurn, liveTurnsIn, partsOf } from "./state/live"
import {
  documentVersion,
  ducks,
  findDuck,
  findSurface,
  isUnread,
  memoriesOf,
  messagesOfRoom,
  pluginsOf,
  rooms,
  roomListings,
  skillsOf,
  surfacesOfRoom,
  tabsOfRoom,
  unreadOfRoom,
  watchOf,
  workspaces,
} from "@duck/client"

const BLANK: DuckDraft = {
  id: "",
  name: "",
  title: "",
  description: "",
  color: "#2e6a4e",
  origin: "custom",
  driver: undefined,
  instructions: "",
  replyStyle: "",
  blind: false,
  model: undefined,
  skills: [],
  // A new duck keeps memories; the sheet can switch that off.
  capabilities: [{ id: "memory", config: {} }],
  legacyTabs: { names: {} },
  caresAbout: [],
  // A new duck answers you and no other duck; the sheet can switch either on.
  wakesOnDucks: false,
  wakesDucks: false,
  routines: [],
  limits: {
    maxTurns: 8,
    duckCallDepth: 1,
    turnTimeoutMs: 60_000,
    budgetUsd: 1,
    compaction: { reserveTokens: 20_000, keepRecentTokens: 40_000 },
  },
}

/** The draft as it was opened is the one source of truth for whether leaving would lose work. */
type DuckEditor = {
  duckId: string
  expectedVersion: number
  draft: DuckDraft
  openedDraft: DuckDraft
}

function cloneDraft(draft: DuckDraft): DuckDraft {
  return structuredClone(draft)
}

/** Drafts contain only definition data, so their serialized document is their complete equality. */
function hasUnsavedChanges(editor: DuckEditor): boolean {
  return JSON.stringify(editor.draft) !== JSON.stringify(editor.openedDraft)
}

/** A turn in flight, as the log renders it before the core commits its message. */
function liveMessageOf(turn: LiveTurn): Message {
  return {
    id: `live-${turn.turnId}`,
    roomId: turn.roomId,
    author: turn.duckId,
    at: turn.at,
    parts: partsOf(turn),
  }
}

function isText(part: MessagePart): part is Extract<MessagePart, { type: "text" }> {
  return part.type === "text"
}

function textOf(parts: readonly MessagePart[]): string {
  return parts
    .filter(isText)
    .map((part) => part.text)
    .join(" ")
}

/** How close to the end a chat counts as riding it; a fraction of a scroll tick is an exact match. */
const FOLLOW_SLACK_PX = 2

/**
 * The box the page's content scrolls in: a wide window keeps the page column at
 * one screen and scrolls that column; a narrow one stacks the columns and lets
 * the window scroll (§6). Which one it is comes from the column's own layout.
 */
function scrollerOf(column: HTMLElement) {
  if (getComputedStyle(column).overflowY !== "visible") {
    return {
      top: (): number => column.scrollTop,
      moveTo: (top: number): void => {
        column.scrollTop = top
      },
      end: (): number => column.scrollHeight - column.clientHeight,
    }
  }
  return {
    top: (): number => window.scrollY,
    moveTo: (top: number): void => window.scrollTo(0, top),
    end: (): number => document.documentElement.scrollHeight - window.innerHeight,
  }
}

/** How tall a page framed inside a message is drawn; the tab shows it at full height (§6). */
const INLINE_PAGE_HEIGHT = 260

/** What a surface placed in a message needs to be drawn by its renderer's plugin view (§6). */
interface InlineHost {
  views: readonly PluginViewRef[]
  room: Room
  ducks: DuckSpec[]
  /** The pages listener's address (§6): left out when the launch URL names none. */
  pagesOrigin?: string
  send: PluginTabProps["send"]
  subscribe: PluginTabProps["subscribe"]
}

/** Renders a surface inside a message using the store and wire (§6). */
function SurfaceInline({
  surfaceId,
  findSurface,
  request,
  host,
}: {
  surfaceId: string
  findSurface: FindSurfaceFn
  request: RequestFn
  host: InlineHost
}) {
  const { surface, versions, loading } = useSurface(findSurface, request, surfaceId)
  // The tab a surface of this renderer would live in names the plugin view that draws it; the same
  // module draws it here, told which surface through `surfaceId`.
  const tab = useMemo<Tab | undefined>(
    () =>
      surface === undefined
        ? undefined
        : {
            id: `inline_${surface.id}`,
            roomId: surface.roomId,
            duckId: surface.ownerDuckId,
            type: tabTypeOf(surface.renderer),
            renderer: surface.renderer,
            title: surface.title,
          },
    [surface],
  )
  if (loading || surface === undefined || tab === undefined) return null
  const view = host.views.find((candidate) => candidate.tabTypes.includes(tab.type))
  return (
    <InlineSurface surface={surface} versions={versions} onOpen={() => {}}>
      {view === undefined ? undefined : (
        // A framed page has no height of its own, so the message gives it one; a canvas keeps its own.
        <View height={surface.renderer === "html" ? INLINE_PAGE_HEIGHT : undefined}>
          <PluginTab
            view={view}
            room={host.room}
            tab={tab}
            ducks={host.ducks}
            pagesOrigin={host.pagesOrigin}
            surfaceId={surface.id}
            send={host.send}
            subscribe={host.subscribe}
          />
        </View>
      )}
    </InlineSurface>
  )
}

function slugOf(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
}

/** A saved spec as the sheet edits it: the same document, copied so it can be changed. */
function draftOf(spec: DuckSpec | undefined): DuckDraft {
  if (spec === undefined) return { ...BLANK }
  return {
    id: spec.id,
    name: spec.name,
    title: spec.title,
    description: spec.description,
    color: spec.color,
    origin: spec.origin,
    // A duck that runs on the engine carries no driver of its own: its model names one (§3).
    driver: spec.driver === MODEL_DRIVER_ID ? undefined : spec.driver,
    instructions: spec.instructions,
    replyStyle: spec.replyStyle ?? "",
    blind: spec.blind,
    model: spec.model,
    skills: [...spec.skills],
    capabilities: spec.capabilities.map((capability) => ({
      id: capability.id,
      config: capability.config,
    })),
    legacyTabs: spec.tabs,
    caresAbout: [...spec.caresAbout],
    wakesOnDucks: spec.wakesOnDucks === true,
    wakesDucks: spec.wakesDucks === true,
    routines: spec.routines.map((routine) => ({ ...routine })),
    limits: { ...spec.limits, compaction: { ...spec.limits.compaction } },
  }
}

/** The page's top padding; what sticks to the top of a channel covers it (§4). */
const PAGE_TOP = 22

/** The surface a tab shows: its own when the tab names one, else its duck's tab surface (§6). */
function surfaceOfTab(surfaces: readonly Surface[], tab: Tab): Surface | undefined {
  return tab.surfaceId === undefined
    ? surfaces.find((item) => item.placement === "tab" && item.ownerDuckId === tab.duckId)
    : surfaces.find((item) => item.id === tab.surfaceId)
}

/** The draft as the spec `duck.save` writes, keeping the origin it was installed with (§3). */
function specOf(draft: DuckDraft, id: string, previous: DuckSpec | undefined): DuckSpec {
  const replyStyle = draft.replyStyle.trim()
  return {
    id,
    name: draft.name.trim(),
    title: draft.title.trim(),
    description: draft.description.trim(),
    color: draft.color,
    origin: previous?.origin ?? draft.origin,
    ...(draft.driver === undefined ? {} : { driver: draft.driver }),
    instructions: draft.instructions,
    ...(replyStyle.length > 0 ? { replyStyle } : {}),
    ...(draft.model === undefined ? {} : { model: draft.model }),
    blind: draft.blind,
    skills: [...draft.skills],
    capabilities: draft.capabilities.map((capability) => ({
      id: capability.id,
      config: capability.config,
    })),
    caresAbout: [...draft.caresAbout],
    ...(draft.wakesOnDucks ? { wakesOnDucks: true } : {}),
    ...(draft.wakesDucks ? { wakesDucks: true } : {}),
    routines: draft.routines.map((routine) => ({ ...routine })),
    tabs: draft.legacyTabs,
    limits: {
      maxTurns: draft.limits.maxTurns > 0 ? Math.round(draft.limits.maxTurns) : 8,
      duckCallDepth: Math.max(0, Math.round(draft.limits.duckCallDepth)),
      turnTimeoutMs:
        draft.limits.turnTimeoutMs > 0 ? Math.round(draft.limits.turnTimeoutMs) : 60_000,
      budgetUsd: Math.max(0, draft.limits.budgetUsd),
      compaction: {
        reserveTokens: Math.max(0, Math.round(draft.limits.compaction.reserveTokens)),
        keepRecentTokens: Math.max(0, Math.round(draft.limits.compaction.keepRecentTokens)),
      },
    },
  }
}

const FileEditor = lazy(() => import("./files/FileEditor"))
const FileStatus = lazy(() => import("./files/FileStatus"))

/** The web client: one room, its log, its tabs, and the ducks that write them. */
export function App() {
  const launch = useMemo(() => readLaunch(window.location.href), [])
  // Destructured so a dependency list can name one stable callback: the hook's
  // return object is rebuilt every render.
  const { store, live, state, stateDetail, views, request, invoke, send: pluginSend, subscribe, onPrivate, simulateSave } = useCore(launch)

  const [section, setSection] = useState<RailSection>("channels")
  const [roomId, setRoomId] = useState<string | undefined>(undefined)
  // Choosing a room view can enlarge a panel. Focusing a panel in the split never does.
  const [{ tab, maximized }, selectTab] = useState<{ tab: string; maximized?: boolean }>({ tab: "chat" })
  const [pickedPage, setPickedPage] = useState<string>()
  const { draftFor, updateDraft, post } = useMessageDrafts(roomId, request)
  const { text: draft, refs, context } = draftFor()
  const { narrow } = useMedia()
  const [channelListOpen, setChannelListOpen] = useState<boolean>()
  const [searchOpen, setSearchOpen] = useState(false)
  const openCommands = useRef<() => void>(null)
  /** The watch list as the core answered it: each entry, its kind, and the files it covers (§6). */
  const [tree, setTree] = useState<WatchTree | undefined>(undefined)
  const [creating, setCreating] = useState(false)
  const [watchRevision, refreshWatches] = useState(0)
  const [thread, setThread] = useState<string | undefined>(undefined)
  const [sheet, setSheet] = useState<DuckEditor | undefined>(undefined)
  /** Set only after an attempted exit that would discard a changed duck draft. */
  const [leavingDuck, setLeavingDuck] = useState(false)
  /** The refusal the person has to read, kept whole so its code says whether it describes an outage. */
  const [notice, setNotice] = useState<ReplyError | undefined>(undefined)
  const [catalog, setCatalog] = useState<ProviderCatalog | undefined>(undefined)
  /** What the sources that can look around found, for "Found on this computer" (§3). */
  const [found, setFound] = useState<readonly FoundProvider[]>([])
  /** Whether the settings section shows the providers page instead of the settings document. */
  const [providersOpen, setProvidersOpen] = useState(false)
  /** The provider whose page is open; `undefined` shows the list. */
  const [providerId, setProviderId] = useState<string | undefined>(undefined)
  /** The custom agent the dialog edits, or `"new"` when it adds one (§3). */
  const [agent, setAgent] = useState<CustomAgent | "new" | undefined>(undefined)
  const [versions, setVersions] = useState<readonly number[]>([])
  const [busy, setBusy] = useState(false)
  const [marketBusy, setMarketBusy] = useState(false)
  const [marketEntries, setMarketEntries] = useState<readonly MarketEntry[]>([])
  const [marketError, setMarketError] = useState<string | undefined>(undefined)
  const [marketInspection, setMarketInspection] = useState<MarketInspection | undefined>(undefined)
  /**
   * The duck a look in the marketplace is showing (§9): the row it came from, its name, and the
   * document the source sent. Nothing is saved until the person adds it.
   */
  const [look, setLook] = useState<
    { entryId: string; name: string; spec: DuckSpec } | undefined
  >(undefined)
  const [marketKind, setMarketKind] = useState<MarketListKind>("duck")
  const [workshop, setWorkshop] = useState<{ duckId: string } | undefined>(undefined)
  const [workshopResolved, setWorkshopResolved] = useState<ResolvedPrompt | undefined>(undefined)
  const [workshopChanges, setWorkshopChanges] = useState<ChangeRecord[]>([])
  const [workshopRecords, setWorkshopRecords] = useState<ReactionRecord[]>([])
  const [workshopReplay, setWorkshopReplay] = useState<ReplayResult | undefined>(undefined)
  const [saveTargets, setSaveTargets] = useState<readonly SaveTargetInfo[]>([])
  const [settings, setSettings] = useState<Settings | undefined>(undefined)
  // Tabs opened this session stop claiming new output at the mark they carried (§4).
  const [readAt, setReadAt] = useState<Record<string, number>>({})
  /** A send whose own message has not yet been scrolled into view. */
  const [follow, setFollow] = useState<{ roomId: string; mine: number } | undefined>(undefined)
  /** The debug view the person has open, or undefined when the debug button is idle (§8). */
  const [debugView, setDebugView] = useState<DebugView | undefined>(undefined)
  const [debugSnapshot, setDebugSnapshot] = useState<DebugSnapshot | undefined>(undefined)
  const [debugError, setDebugError] = useState<string | undefined>(undefined)
  const log = useRef<HTMLDivElement>(null)
  function followConversation() {
    if (ridingEnd.current && log.current) log.current.scrollTop = log.current.scrollHeight
  }
  const pageColumn = useRef<HTMLElement | null>(null)
  const chatColumn = useRef<HTMLElement | null>(null)
  /** Where each view was left scrolled, by the key the page names it with. */
  const scrollAt = useRef(new Map<string, number>())
  /** The view the page last opened, so the one before can keep its place. */
  const openedView = useRef("")
  /** Whether the open chat sits at its end: it stays there while content lands until the person scrolls away. */
  const ridingEnd = useRef(false)

  // The link is what a command travels on, so the first read waits for it: asking before the socket
  // opens is a command that only answers "not connected" (§11).
  useEffect(() => {
    if (state !== "live") return
    void (async () => {
      const replied = await request("save.targets", {})
      if (replied.ok) setSaveTargets(replied.payload.targets)
    })()
  }, [state, request])

  // While a debug view is open, ask the core what every duck is doing once a second,
  // so a stuck turn is visible without guessing from the room log (§8).
  useEffect(() => {
    if (debugView === undefined || state !== "live") return
    let cancelled = false
    let inFlight = false
    const load = (): void => {
      if (inFlight) return
      inFlight = true
      void request("debug.snapshot", {}).then((replied) => {
        inFlight = false
        if (cancelled) return
        if (replied.ok) {
          setDebugSnapshot(replied.payload)
          setDebugError(undefined)
        } else {
          setDebugError(replied.error.message)
        }
      })
    }
    load()
    const timer = setInterval(load, 1000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [debugView, state, request])

  const allRooms = rooms(store)
  const allDucks = ducks(store)
  const room = allRooms.find((item) => item.id === roomId)
  const messages = messagesOfRoom(store, roomId)
  const mine = messages.filter((item) => item.author === YOU_AUTHOR).length

  // A message the person just sent is brought into view as soon as it lands in the log, whether
  // the core's patch arrives before or after the command's reply. The count of their own messages
  // in the room is the signal.
  useLayoutEffect(() => {
    if (follow === undefined) return
    if (follow.roomId !== roomId) {
      setFollow(undefined)
      return
    }
    if (mine <= follow.mine) return
    setFollow(undefined)
    ridingEnd.current = true
    followConversation()
  }, [follow, roomId, mine])
  const turns = roomId === undefined ? [] : liveTurnsIn(live, roomId)
  // A turn with nothing written yet is a duck thinking: it is named in the line over the
  // composer, and gets a row of its own only once it writes, so a duck that stays silent
  // never opens one.
  const writing = turns.filter((turn) => partsOf(turn).length > 0)
  const thinking = turns
    .filter((turn) => partsOf(turn).length === 0)
    .map((turn) => authorOf(turn.duckId, findDuck(store, turn.duckId)))
  const roomDucks = useMemo(
    () => (room?.duckIds ?? []).map((id) => ({ id, spec: findDuck(store, id) })),
    [room, store],
  )
  const names = roomDucks.map((duck) => duck.spec?.name ?? duck.id)
  const unread = unreadOfRoom(store, roomId)
  const roomTabs = tabsOfRoom(store, roomId)
  /** The channel's own files tab, and whether it is the one on screen (§6). */
  const filesTab = roomTabs.find((item) => item.type === FILES_TAB_TYPE)
  const dock = useRoomLayout(room, request, narrow)
  const restoredRoom = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    if (!room || restoredRoom.current === room.id) return
    restoredRoom.current = room.id
    if (room.layout === undefined) return
    const group = dock.layout.groups.find(({ id }) => id === dock.layout.activeGroup)
    if (group) selectTab({ tab: group.active === "files" ? filesTab?.id ?? "chat" : group.active })
  }, [room, filesTab?.id, dock.layout])
  const onFiles = filesTab !== undefined && !dock.layout.collapsed.includes("files")
  const files = useFiles(request, roomId, section === "channels" && onFiles)
  const spaces = useWorkspaces(workspaces(store), roomId, request, setNotice, files.open)
  const inRoom = section === "channels" && room !== undefined
  const folded = (key: string) => dock.layout.collapsed.includes(key)
  const setFolded = (key: string, hidden: boolean) => {
    if (folded(key) !== hidden) dock.save(collapsePanel(dock.layout, key, hidden))
  }
  // Give the first open editor room for its tree until the person has chosen a layout.
  const autoFold = !!files.current && !dock.customized
  const sidebarOpen = !inRoom || (narrow ? channelListOpen === true : !autoFold && !folded("sidebar"))
  const showSidebar = (shown: boolean) => {
    if (narrow) setChannelListOpen(shown)
    else if (autoFold || shown === folded("sidebar")) dock.save(collapsePanel(dock.layout, "sidebar", !shown))
  }
  const chatHidden = !maximized && folded("chat")
  const panelOf = (id: string) => id === filesTab?.id ? "files"
    : roomTabs.some((item) => item.id === id) ? "pages" : id
  const setTab = (id: string) => {
    const panel = panelOf(id)
    if (panel === "pages") setPickedPage(id === "pages" ? undefined : id)
    setFolded(panel, false)
    selectTab({ tab: id })
  }
  const surfaces = surfacesOfRoom(store, roomId)
  const duckPage = section === "library" && sheet !== undefined
  // The conversation has one scroll position per channel, regardless of the adjacent tab.
  const view =
    section === "channels"
      ? "channels/" + (roomId ?? "")
      : duckPage
        ? `library/duck/${sheet.duckId}`
        : section


  // The page keeps where each view was left. A view that unmounts its content lets the scroll box
  // clamp to nothing, so the place is read off the box as the person scrolls and put back when
  // the view opens again.
  useEffect(() => {
    const remember = (event: Event): void => {
      const column = log.current ?? pageColumn.current
      if (!column || (log.current && (event.target !== column || !column.clientHeight))) return
      const box = scrollerOf(column)
      if (log.current) ridingEnd.current = box.top() >= box.end() - FOLLOW_SLACK_PX
      scrollAt.current.set(openedView.current, box.top())
    }
    window.addEventListener("scroll", remember, true)
    return () => window.removeEventListener("scroll", remember, true)
  }, [])

  // Opening a view puts the box where that view was left, or at the top when it never was. An
  // open chat is the exception: it opens at its newest message and stays there while parts and
  // pages land, until the person scrolls away from it.
  useLayoutEffect(() => {
    const column = log.current ?? pageColumn.current
    if (column === null) return
    const box = scrollerOf(column)
    if (openedView.current === view) {
      followConversation()
      return
    }
    // A chat left riding its end has no place to come back to: it opens at the end again.
    if (ridingEnd.current) scrollAt.current.delete(openedView.current)
    const saved = scrollAt.current.get(view)
    openedView.current = view
    if (saved !== undefined) {
      ridingEnd.current = false
      box.moveTo(saved)
      return
    }
    ridingEnd.current = inRoom
    if (inRoom) followConversation()
    else box.moveTo(0)
  }, [view, inRoom, tab, maximized, chatHidden, sidebarOpen, messages.length, writing.length])

  // Switching rooms replaces the dock's DOM. Watch the current room's log and its contents
  // so panel resizes, late pages and a growing composer keep the latest message in view.
  useEffect(() => {
    if (!inRoom || typeof ResizeObserver === "undefined") return
    const column = chatColumn.current
    if (column === null) return
    const watcher = new ResizeObserver(followConversation)
    watcher.observe(column)
    if (log.current) watcher.observe(log.current)
    return () => watcher.disconnect()
  }, [inRoom, roomId])


  // The core pushes the project's rooms; the first one opens itself.
  useEffect(() => {
    if (roomId !== undefined && allRooms.some((item) => item.id === roomId)) return
    setRoomId(allRooms[0]?.id)
  }, [roomId, allRooms])

  useEffect(() => {
    if (roomId === undefined) return
    void (async () => {
      const opened = await request("room.open", { roomId })
      // Opening a room marks it read, which lifts its dot and its tabs' (§1, §4).
      if (opened.ok) await request("room.read", { roomId })
    })()
  }, [request, roomId])

  /** Reads the settings document; the pickers and the settings page both draw from it (§3, §11). */
  const refreshSettings = useCallback(async () => {
    const replied = await request("settings.get", {})
    if (replied.ok) setSettings(replied.payload)
    else setNotice(replied.error)
  }, [request])

  /** Reads the providers, and the verbs behind each source; nothing here invents one (§3). */
  const refreshCatalog = useCallback(async () => {
    const replied = await request("providers.list", {})
    if (replied.ok) setCatalog(replied.payload)
    else setNotice(replied.error)
  }, [request])

  // A model picker needs both halves: the models a provider offers, and the settings that hide some
  // of them. So both are read once the link is live, and again whenever their page opens.
  useEffect(() => {
    if (state !== "live") return
    void refreshCatalog()
    void refreshSettings()
  }, [state, refreshCatalog, refreshSettings])

  useEffect(() => {
    if (section !== "settings") return
    void refreshCatalog()
    void refreshSettings()
  }, [section, refreshCatalog, refreshSettings])

  // "Not connected" describes an outage, not a refusal to read: the link coming up is what ends it,
  // and nothing else is lifted, so an error the person still has to see stays on screen (§11).
  useEffect(() => {
    if (state === "live") setNotice((held) => (held?.code === "offline" ? undefined : held))
  }, [state])

  // Fetch workshop data when a workshop is open (§8). room is guaranteed to be
  // set when workshop is set (the app guards against workshop without a room).
  useEffect(() => {
    if (workshop === undefined || room === undefined) return
    void (async () => {
      const [resolved, listed, records] = await Promise.all([
        request("prompt.resolve", { duckId: workshop.duckId, roomId: room.id }),
        request("replay.list", { roomId: room.id }),
        request("reactions.list", { roomId: room.id }),
      ])
      if (resolved.ok) setWorkshopResolved(resolved.payload)
      if (listed.ok) setWorkshopChanges(listed.payload.changes)
      if (records.ok) setWorkshopRecords(records.payload.records)
    })()
  }, [workshop, request, room])

  const legacy = watchOf(store, roomId)?.paths ?? []
  const entries = tree?.roomId === roomId && tree ? tree.entries : []
  const paused = new Set(entries.filter((item) => item.paused).map((item) => item.path))
  const activeLegacy = legacy.filter((path) => !paused.has(path))
  const attachedCount = activeLegacy.length + spaces.linked.length
  const watched = [...activeLegacy, ...spaces.marked]
  const home = store.header.home
  // Disk changes already arrive as edit cards. Only those cards invalidate the expanded folders.
  const lastEdit = messages.findLast((message) => message.parts.some((part) => part.type === "data-edit"))
  const revision = JSON.stringify([watchRevision, lastEdit?.id])
  const watchKey = JSON.stringify([legacy, ...spaces.linked.map(({ id, watches }) => [id, watches])])
  const refreshTree = useCallback(() => refreshWatches((held) => held + 1), [])

  // A watch snapshot is a small list of explicit marks plus any older watch entries.
  useEffect(() => {
    if ((!onFiles && !searchOpen) || roomId === undefined || !inRoom || state !== "live") return
    let live = true
    void request("watch.get", { roomId }).then((read) => {
      if (!live) return
      if (read.ok) setTree(read.payload)
      else setNotice(read.error)
    })
    window.addEventListener("focus", refreshTree)
    return () => {
      live = false
      window.removeEventListener("focus", refreshTree)
    }
  }, [onFiles, searchOpen, roomId, request, watchKey, inRoom, state, revision, refreshTree])
  const openRoom = (next: string) => {
    setRoomId(next)
    setSection("channels")
    selectTab({ tab: "chat" })
    setPickedPage(undefined)
    setTree(undefined)
    setChannelListOpen(undefined)
    setThread(undefined)
  }

  const send = async (threadRoot?: string, withoutContext = false) => {
    if (roomId === undefined) return
    const posted = await post(listings.get(roomId)?.logEpoch ?? 0, threadRoot, withoutContext)
    if (!posted) return
    if (!posted.ok) setNotice(posted.error)
    else if (threadRoot === undefined) setFollow({ roomId, mine })
  }

  /** Replaces the room's watch list; the tree redraws from the document that comes back (§6, §7). */
  const setWatch = async (paths: string[]) => {
    if (roomId === undefined) return
    const saved = await request("watch.set", { roomId, paths })
    if (!saved.ok) setNotice(saved.error)
  }

  /**
   * Creates a channel from the dialog and opens it. Resolves to a message for the
   * dialog to show, or undefined once the channel was made.
   */
  const createRoom = async (name: string, duckIds: string[]): Promise<string | undefined> => {
    setNotice(undefined)
    const made = await request("room.create", { name, duckIds })
    if (!made.ok) return made.error.message
    setCreating(false)
    openRoom(made.payload.id)
    return undefined
  }

  /** Adds a duck to the open channel, or takes it out. */
  const setInChannel = async (duckId: string, inChannel: boolean) => {
    if (room === undefined) return
    const saved = await request(inChannel ? "room.roster.add" : "room.roster.remove", {
      roomId: room.id,
      duckId,
    })
    if (!saved.ok) setNotice(saved.error)
  }

  /** Switches a duck on or off in the library: whether it joins a new channel by itself. */
  const toggleEnabled = async (duckId: string) => {
    const spec = findDuck(store, duckId)
    if (spec === undefined) return
    const saved = await request("duck.save", {
      duckId,
      expectedVersion: documentVersion(store, "duck-spec", duckId),
      spec: { ...spec, enabled: !isEnabled(spec) },
    })
    if (!saved.ok) setNotice(saved.error)
  }

  /**
   * Writes the settings document whole, then re-reads it so the page shows what landed (§11), and
   * answers whether the write landed. A key travels beside the document and never inside it, so
   * saving one also re-reads the providers: the status line and the pill say where the key a turn
   * will run on comes from.
   */
  const writeSettings = async (next: Settings, key?: SettingsKeyWrite): Promise<boolean> => {
    setBusy(true)
    const replied = await request(
      "settings.set",
      key === undefined ? { settings: next } : { settings: next, key },
    )
    setBusy(false)
    if (!replied.ok) {
      setNotice(replied.error)
      return false
    }
    void refreshSettings()
    if (key !== undefined) void refreshCatalog()
    return true
  }

  /** Saves the key the provider page typed, or takes the saved one out with `null` (§11). */
  const writeKey = (id: string, value: string | null): Promise<boolean> => {
    if (settings === undefined) return Promise.resolve(false)
    return writeSettings(settings, { provider: id, value })
  }

  /** One provider's app-owned entry: the models it hides, its variables, whether it is offered. */
  const writeProviderEntry = (id: string, entry: ProviderEntry) => {
    if (settings === undefined) return
    writeSettings({ ...settings, providers: { ...settings.providers, [id]: entry } })
  }

  /** The app-wide default model: the provider page writes it, the settings page shows it (§3). */
  const writeDefaultModel = (model: ModelRef | undefined) => {
    if (settings === undefined) return
    writeSettings({ ...settings, defaultModel: model })
  }

  const saveAgent = (value: CustomAgent) => {
    setAgent(undefined)
    if (settings === undefined) return
    const others = settings.customAgents.filter((entry) => entry.id !== value.id)
    writeSettings({ ...settings, customAgents: [...others, value] })
  }

  const deleteAgent = (value: CustomAgent) => {
    if (settings === undefined) return
    const kept = settings.customAgents.filter((entry) => entry.id !== value.id)
    writeSettings({ ...settings, customAgents: kept })
  }

  /** "Scan again" and "Found on this computer": what the sources can see (§3). */
  const scanProviders = () => {
    void request("providers.scan", {}).then((replied) => {
      if (replied.ok) setFound(replied.payload.providers)
      else setNotice(replied.error)
    })
  }

  const restartProviders = (id?: string) => {
    const payload = id === undefined ? {} : { providerId: id }
    void request("providers.restart", payload).then((replied) => {
      if (!replied.ok) setNotice(replied.error)
    })
  }

  const checkUpdates = (id: string) => {
    void request("providers.checkUpdate", { providerId: id }).then((replied) => {
      if (replied.ok) void refreshCatalog()
      else setNotice(replied.error)
    })
  }

  const searchRegistry = async (query: string): Promise<readonly RegistryEntry[]> => {
    const replied = await request("providers.registry.search", { query })
    if (replied.ok) return replied.payload.entries
    setNotice(replied.error)
    return []
  }

  /** "Add" on a registry row, and "Delete" on one already here: the source owns the runtime (§3). */
  const changeRegistry = (source: string, entryId: string, adding: boolean) => {
    const command = adding ? "providers.registry.install" : "providers.registry.remove"
    void request(command, { source, entryId }).then((replied) => {
      if (replied.ok) {
        void refreshCatalog()
        void refreshSettings()
      } else setNotice(replied.error)
    })
  }

  const openDuck = (duckId: string) => {
    const draft = draftOf(findDuck(store, duckId))
    // Bind the draft to the spec the user opened, even after another window patches it.
    const expectedVersion = documentVersion(store, "duck-spec", duckId)
    setSheet({ duckId, expectedVersion, draft, openedDraft: cloneDraft(draft) })
    void (async () => {
      const listed = await request("duck.versions", { duckId })
      if (listed.ok) setVersions(listed.payload.versions)
    })()
  }

  const createDuck = () => {
    const draft = cloneDraft(BLANK)
    setSheet({ duckId: "", expectedVersion: 0, draft, openedDraft: cloneDraft(draft) })
  }

  /** Leaves immediately when nothing changed; otherwise lets the person decide what happens to it. */
  const requestDuckExit = () => {
    if (sheet !== undefined && hasUnsavedChanges(sheet)) {
      setLeavingDuck(true)
      return
    }
    setSheet(undefined)
  }

  const saveDuck = useCallback(async () => {
    if (sheet === undefined || busy) return
    const id = sheet.duckId || slugOf(sheet.draft.name)
    if (id.length === 0 || sheet.draft.name.trim().length === 0) return
    setBusy(true)
    const saved = await request("duck.save", {
      duckId: id,
      expectedVersion: sheet.expectedVersion,
      spec: specOf(sheet.draft, id, findDuck(store, id)),
    })
    setBusy(false)
    if (!saved.ok) {
      setNotice(saved.error)
      return
    }
    setLeavingDuck(false)
    setSheet(undefined)
  }, [busy, request, sheet, store])

  /** A duck leaves as one JSON file the project can import again (§9). */
  const exportDuck = async () => {
    if (sheet === undefined || sheet.duckId.length === 0) return
    const exported = await request("duck.export", { duckId: sheet.duckId })
    if (!exported.ok) {
      setNotice(exported.error)
      return
    }
    const blob = new Blob([JSON.stringify(exported.payload, null, 2)], {
      type: "application/json",
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement("a")
    anchor.href = url
    anchor.download = `${sheet.duckId}.duck.json`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  /** Rolling back makes that version current; the sheet then edits what the core saved (§8). */
  const rollbackDuck = async (version: number) => {
    if (sheet === undefined) return
    const rolled = await request("duck.rollback", {
      duckId: sheet.duckId,
      version,
      expectedVersion: sheet.expectedVersion,
    })
    if (!rolled.ok) {
      setNotice(rolled.error)
      return
    }
    const draft = draftOf(rolled.payload.spec)
    setSheet({ ...sheet, expectedVersion: rolled.payload.version, draft, openedDraft: cloneDraft(draft) })
    const listed = await request("duck.versions", { duckId: sheet.duckId })
    if (listed.ok) setVersions(listed.payload.versions)
  }

  // Market handlers (§9).
  const handleMarketList = useCallback(
    (query: MarketQuery) => {
      setMarketError(undefined)
      setMarketInspection(undefined)
      setMarketBusy(true)
      void request("market.list", query).then((replied) => {
        setMarketBusy(false)
        // The marketplace is what the sources answer now, so the rows are the reply's (§9).
        if (replied.ok) setMarketEntries(replied.payload.entries)
        else setMarketError(replied.error.message)
      })
    },
    [request],
  )

  const handleMarketInspect = useCallback(
    (source: string) => {
      setMarketError(undefined)
      setMarketBusy(true)
      void request("market.inspect", { source }).then((replied) => {
        setMarketBusy(false)
        if (replied.ok) setMarketInspection(replied.payload)
        else setMarketError(replied.error.message)
      })
    },
    [request],
  )

  /** A look at one catalog duck (§9): the marketplace's inspect, shown before anything is added. */
  const handleMarketLook = useCallback(
    (entryId: string) => {
      setMarketError(undefined)
      setMarketBusy(true)
      void request("market.inspect", { entryId }).then((replied) => {
        setMarketBusy(false)
        if (!replied.ok) {
          setMarketError(replied.error.message)
          return
        }
        if (replied.payload.spec === undefined) {
          setMarketError(`${replied.payload.name} came back without its definition`)
          return
        }
        setLook({ entryId, name: replied.payload.name, spec: replied.payload.spec })
      })
    },
    [request],
  )

  const handleMarketInstall = useCallback(
    (target: MarketTarget) => {
      setMarketError(undefined)
      setMarketBusy(true)
      void request("market.install", target).then((replied) => {
        setMarketBusy(false)
        if (!replied.ok) setMarketError(replied.error.message)
      })
    },
    [request],
  )

  const handleMarketUninstall = useCallback(
    (entryId: string) => {
      setMarketError(undefined)
      setMarketBusy(true)
      void request("market.uninstall", { entryId }).then((replied) => {
        setMarketBusy(false)
        if (!replied.ok) setMarketError(replied.error.message)
      })
    },
    [request],
  )

  const handleMarketUpdate = useCallback(
    (entryId: string) => {
      setMarketError(undefined)
      setMarketBusy(true)
      const expectedVersion = documentVersion(store, "duck-spec", entryId)
      void request("market.update", { entryId, expectedVersion }).then((replied) => {
        setMarketBusy(false)
        if (!replied.ok) setMarketError(replied.error.message)
      })
    },
    [request, store],
  )

  // Workshop handlers (§8).
  const handleWorkshopResolve = useCallback(() => {
    if (workshop === undefined || room === undefined) return
    void (async () => {
      const resolved = await request("prompt.resolve", { duckId: workshop.duckId, roomId: room.id })
      if (resolved.ok) setWorkshopResolved(resolved.payload)
    })()
  }, [workshop, room, request])

  const handleWorkshopRunChange = useCallback(
    (changeId: string) => {
      if (workshop === undefined || room === undefined) return
      void (async () => {
        const replayed = await request("replay.run", {
          duckId: workshop.duckId,
          changeId,
        })
        if (replayed.ok) setWorkshopReplay(replayed.payload)
      })()
    },
    [workshop, room, request],
  )

  const handleWorkshopClose = useCallback(() => {
    setWorkshop(undefined)
    setWorkshopResolved(undefined)
    setWorkshopChanges([])
    setWorkshopRecords([])
    setWorkshopReplay(undefined)
  }, [])


  /*
   * The sidebar paints every room, and only the room that is open has its messages here: the
   * count, the line and the dot come from each room's index and the summary the core keeps on it
   * (§6, §11, §12).
   */
  const listings = roomListings(store)
  const sidebarRooms: SidebarRoom[] = allRooms.map((item) => {
    const listing = listings.get(item.id)
    return {
      id: item.id,
      name: item.name,
      preview: listing?.preview ?? "nothing yet",
      count: listing?.count ?? 0,
      unread: listing?.unread ?? false,
    }
  })

  const sidebarDucks: SidebarDuck[] = allDucks.map((spec) => ({
    id: spec.id,
    name: spec.name,
    title: spec.title,
    tint: tintOf(spec.color),
    enabled: isEnabled(spec),
  }))

  const channelDucks: ChannelDuck[] = allDucks.map((spec) => ({
    id: spec.id,
    name: spec.name,
    title: spec.title,
    tint: tintOf(spec.color),
  }))

  /** What a model picker may offer: the providers left on, with the models they leave shown (§3). */
  const pickable =
    catalog === undefined
      ? []
      : pickableProviders(catalog.providers, settings)

  // The sheet offers what the host registered and what the project installed (§3, §7).
  const capabilities = store.header.capabilities
  const skills = skillsOf(store).map((skill) => skill.name)

  // Every tab the room's own documents name, chat first (§6). A type the plugins
  // draw and the ones this build draws are read the same way: from the document.
  const stripTabs: RoomTab[] = [
    { id: "chat", label: "chat" },
    ...roomTabs.filter((item) => isChannelTab(item) || item.pinned !== false).map((item) => ({
      id: item.id,
      label: item.title || item.type,
      ...(isChannelTab(item) ? {} : { ducks: true }),
    })),
  ]
  const activeTab = roomTabs.find((item) => item.id === pickedPage)

  const tabStatus = useMemo(() => {
    const status: Record<string, TabStatus> = { chat: { count: messages.length } }
    for (const item of roomTabs) {
      const mark = unread.get(item.id)
      const stamp = readAt[item.id]
      const dot =
        mark !== undefined &&
        (stamp === undefined || stamp < mark) &&
        isUnread(mark, messages.at(-1)?.at)
      const spec = findDuck(store, item.duckId)
      const owner =
        spec === undefined
          ? {}
          : { owner: { name: spec.name, tint: tintOf(spec.color), about: spec.title } }
      if (item.type === FILES_TAB_TYPE) {
        status[item.id] = { count: attachedCount, dot }
        continue
      }
      const surface = surfaceOfTab(surfaces, item)
      status[item.id] = {
        ...(surface === undefined ? {} : { version: surface.version }),
        dot,
        ...owner,
      }
    }
    return status
  }, [store, messages, roomTabs, surfaces, unread, readAt, attachedCount])
  const directory = {
    pages: roomTabs
      .filter((item) => !isChannelTab(item))
      .map((item) => ({ ...item, expectedVersion: documentVersion(store, "tab", item.id) })),
    status: tabStatus,
    open(id: string) {
      setTab(id)
      setReadAt((current) => ({ ...current, [id]: Date.now() }))
    },
    async update(page: DirectoryPage, change: CommandPayloads["page.update"]["change"]) {
      const result = await request("page.update", {
        roomId: page.roomId,
        tabId: page.id,
        expectedVersion: page.expectedVersion,
        change,
      })
      if (!result.ok) setNotice(result.error)
      return result.ok
    },
  }

  const reviews = reviewStates(messages)
  function focusComposer() {
    if (narrow) setTab("chat")
    else setFolded("chat", false)
    requestAnimationFrame(() => log.current?.querySelector<HTMLTextAreaElement>('textarea[aria-label="message"]')?.focus())
  }
  const workspace = usePluginWorkspace({
    room, capabilities, ducks: allDucks.filter((item) => room?.duckIds.includes(item.id)),
    files, linked: spaces.linked, live: state === "live", send: pluginSend, invoke, subscribe, onPrivate,
    defaultModel: settings?.defaultModel, logEpoch: listings.get(roomId ?? "")?.logEpoch ?? 0,
    reviews: [...reviews.values()], activate: (key) => setTab(key === "files" ? filesTab?.id ?? key : key),
    openThread: setThread,
    compose(context) {
      updateDraft({ context })
      focusComposer()
    },
    notify: (message) => setNotice({ code: "workspace", message }),
    openCommands: () => openCommands.current?.(),
  })
  function reviewLocation(id: string) {
    const state = reviews.get(id)
    if (state) return { state, outdated: workspace.outdated[id] }
  }
  const discussion = thread ? reviewLocation(thread) : undefined
  const reviewControls = discussion && workspace.review ? {
    onResolve: () => void workspace.review?.(discussion.state, "resolve"),
    onReopen: () => void workspace.review?.(discussion.state, "reopen"),
    onReattach: () => void workspace.review?.(discussion.state, "reattach"),
  } : undefined
  const threadRoot = thread === undefined ? undefined : messages.find((item) => item.id === thread)
  const threadReplies: ThreadReply[] = messages
    .filter((item) => item.threadRoot === thread)
    .map((item) => {
      const author = authorOf(item.author, findDuck(store, item.author))
      return {
        author,
        text: textOf(item.parts),
        when: clock(item.at),
        deliveries: item.deliveries,
      }
    })

  /** The channel the thread's column draws for, and nothing while no thread is open (§6). */
  const panelRoom = section === "channels" && threadRoot !== undefined ? room : undefined


  /** The duck editor: a page of its own in the library, a sheet over a channel anywhere else. */
  const duckEditor = (layout: "sheet" | "page") =>
    sheet === undefined ? null : (
      <DuckSheet
        layout={layout}
        draft={sheet.draft}
        capabilities={capabilities}
        skills={skills}
        providers={pickable}
        capabilityDefaults={settings?.capabilityDefaults ?? {}}
        versions={versions}
        memories={memoriesOf(store, sheet.duckId)}
        onMemories={(entries) => {
          void request("duck.memory.set", { duckId: sheet.duckId, entries }).then((set) => {
            if (!set.ok) setNotice(set.error)
          })
        }}
        busy={busy}
        onChange={(patch) =>
          setSheet((current) =>
            current === undefined ? current : { ...current, draft: { ...current.draft, ...patch } },
          )
        }
        onSave={() => void saveDuck()}
        onCancel={requestDuckExit}
        onExport={() => void exportDuck()}
        onRollback={(version) => void rollbackDuck(version)}
      />
    )

  const visibleFiles = [...new Set([
    ...entries.flatMap((entry) => entry.files.map((file) => file.path)),
    ...files.tabs.map((file) => file.path),
  ])]
  const searchItems = searchOpen
    ? [
        ...directory.pages.map((page) => ({
          name: page.title || page.type,
          kind: "Page",
          open: () => directory.open(page.id),
        })),
        ...visibleFiles.map((path) => ({
          name: path,
          kind: "File",
          open: () => {
            if (filesTab) setTab(filesTab.id)
            void files.open(path)
          },
        })),
      ]
    : []
  const conversation = room && (
    <View
      flexDirection="column"
      flexGrow={1}
      flexShrink={0}
      width="100%"
      ref={(node) => {
        chatColumn.current = node as HTMLElement | null
      }}
    >
      <View
        role="log"
        aria-label="room log"
        gap={18}
        paddingTop={18}
        paddingBottom={8}
        maxWidth={900}
        width="100%"
        marginHorizontal="auto"
      >
        {messages.length === 0 && writing.length === 0 ? (
          <Text fontSize={12} lineHeight="18px" color={palette.faint} paddingVertical={6}>
            nothing yet
          </Text>
        ) : (
          <>
            {messages.map((message) => (
              <MessageRow
                key={message.id}
                message={message}
                author={authorOf(message.author, findDuck(store, message.author))}
                names={names}
                replies={messages.filter((item) => item.threadRoot === message.id).length}
                review={reviewLocation(message.id)}
                onReply={() => setThread(message.threadRoot ?? message.id)}
                loadSteps={
                  message.turn === undefined
                    ? undefined
                    : async () => {
                        const read = await request("message.steps", {
                          roomId: message.roomId,
                          messageId: message.id,
                        })
                        return read.ok ? read.payload.steps : []
                      }
                }
                saveTargets={saveTargets.length === 0 ? undefined : saveTargets}
                onSave={(targetId: string) => {
                  void request("save.run", {
                    target: targetId,
                    kind: "message",
                    id: message.id,
                  })
                }}
                renderSurface={(surfaceId, _) => (
                  <SurfaceInline
                    surfaceId={surfaceId}
                    findSurface={(sid) => findSurface(store, sid)}
                    request={request}
                    host={{
                      views,
                      room,
                      ducks: allDucks,
                      pagesOrigin: launch.pagesOrigin,
                      send: pluginSend,
                      subscribe,
                    }}
                  />
                )}
              />
            ))}
            {writing.map((turn) => (
              <MessageRow
                key={`live-${turn.turnId}`}
                message={liveMessageOf(turn)}
                author={authorOf(turn.duckId, findDuck(store, turn.duckId))}
                names={names}
                replies={0}
                onReply={() => undefined}
                live
                saveTargets={saveTargets.length === 0 ? undefined : saveTargets}
                onSave={(targetId: string) => {
                  void request("save.run", {
                    target: targetId,
                    kind: "message",
                    id: turn.turnId,
                  })
                }}
                renderSurface={(surfaceId, _) => (
                  <SurfaceInline
                    surfaceId={surfaceId}
                    findSurface={(sid) => findSurface(store, sid)}
                    request={request}
                    host={{
                      views,
                      room,
                      ducks: allDucks,
                      pagesOrigin: launch.pagesOrigin,
                      send: pluginSend,
                      subscribe,
                    }}
                  />
                )}
              />
            ))}
          </>
        )}
      </View>

      {context && (
        <ContextChip
          key={context.contextId}
          context={context}
          remove={() => updateDraft({ context: undefined })}
          retry={workspace.ask && state === "live" ? () => {
            const selection = workspace.editor.access.selection()
            if (selection && selection.from !== selection.to) workspace.ask?.(selection)
            else setNotice({ code: "unavailable", message: "Select the text to share in Files first." })
          } : undefined}
          sendWithout={state === "live" && (draft.trim() || refs.length) ? () => void send(undefined, true) : undefined}
        />
      )}
      <Composer
        status={<ThinkingLine ducks={thinking} />}
        value={draft}
        onChange={(text) => updateDraft({ text })}
        onSend={() => void send()}
        placeholder={`Message #${room.name}`}
        hint="enter sends · shift+enter for a new line"
        disabled={state !== "live"}
        ducks={roomDucks.map((duck) => ({
          id: duck.id,
          name: duck.spec?.name ?? duck.id,
          role: duck.spec?.title ?? "duck",
        }))}
        files={[...new Set([...watched, ...visibleFiles])]}
        refs={refs}
        home={home}
        onRefsChange={(refs) => updateDraft({ refs })}
        onOpenFiles={() => {
          if (filesTab !== undefined) setTab(filesTab.id)
        }}
      />
    </View>
  )
  // The shell owns each panel once. Dockview moves its host without replacing the React subtree.
  const panels: DockPanel[] = []
  if (room) {
    panels.push({
      key: "chat",
      title: "Chat",
      content: (
        <section className="workspace-chat" aria-label="Channel chat">
          <div className="conversation" ref={log}>{conversation}</div>
        </section>
      ),
    })
    if (filesTab) {
      panels.push({
        key: "files",
        title: "Files",
        content: (
          <Suspense fallback={<p>Opening files…</p>}>
            <FileEditor
              treeCollapsed={folded("file-tree")}
              onTreeCollapsed={(hidden) => setFolded("file-tree", hidden)}
              files={files}
              spaces={spaces}
              entries={entries}
              home={home}
              refresh={refreshTree}
              revision={revision}
              onRemove={(path) => void setWatch(legacy.filter((one) => one !== path))}
              ducks={allDucks.filter((duck) => room.duckIds.includes(duck.id))}
              host={workspace.editor}
              extensions={workspace.extensions}
              toolbar={workspace.toolbar}
              selectProject={workspace.selectProject}
              ask={() => {
                const path = files.current?.path
                if (!path) return
                const selection = workspace.editor.access.selection()
                if (selection && selection.to > selection.from) {
                  if (workspace.ask) workspace.ask(selection)
                  else setNotice({ code: "unavailable", message: "Private selection sharing is unavailable." })
                  return
                }
                if (!refs.some((ref) => ref.kind === "file" && ref.id === path)) {
                  updateDraft({ refs: [...refs, { kind: "file", id: path }] })
                }
                focusComposer()
              }}
            />
          </Suspense>
        ),
      })
    }
    panels.push(...workspace.panels)
    panels.push({
      key: "pages",
      title: activeTab?.title ?? "Pages",
      content: (
        <div className="workspace-content">
          {activeTab?.duckId && (
            <Text color={palette.muted} paddingTop={14}>
              {activeTab.title} · {tabStatus[activeTab.id]?.owner?.name ?? activeTab.duckId}
            </Text>
          )}
          {pickedPage === undefined ? (
            <Pages {...directory} />
          ) : activeTab === undefined ? (
            <View maxWidth={880} width="100%" paddingTop={24} paddingBottom={64}>
              <EmptyState
                kicker="tab"
                line="this tab is gone"
                note="the room's tab documents no longer name it; pick another tab"
              />
            </View>
          ) : (
            (() => {
              const pluginView = views.find((v) => v.tabTypes.includes(activeTab.type))
              if (pluginView !== undefined) {
                return (
                  <ViewBoundary>
                    <PluginTab
                      view={pluginView}
                      room={room}
                      tab={activeTab}
                      {...(activeTab.surfaceId ? { surfaceId: activeTab.surfaceId } : {})}
                      ducks={allDucks}
                      pagesOrigin={launch.pagesOrigin}
                      send={pluginSend}
                      subscribe={subscribe}
                    />
                  </ViewBoundary>
                )
              }

              if (activeTab.text !== undefined) return <Markdown text={activeTab.text} />

              // Duck-owned surface tab: show the surface in a frame.
              const surface = surfaceOfTab(surfaces, activeTab)
              if (surface !== undefined) {
                return (
                  <View maxWidth={900} width="100%" paddingTop={22} paddingBottom={64}>
                    <SurfaceFrame surface={surface} versions={[]} onPickVersion={() => {}} />
                  </View>
                )
              }

              return (
                <View maxWidth={900} width="100%" paddingTop={22} paddingBottom={64} gap={10}>
                  <PageHero
                    tab={activeTab.type}
                    roomName={room.name}
                    title="nothing here yet"
                    deck="The duck that owns this tab has not written into it."
                    owner={{
                      name: findDuck(store, activeTab.duckId)?.name ?? "duck",
                      tint: "duck",
                    }}
                    meta={[{ k: "room", v: `#${room.name}` }]}
                  />
                </View>
              )
            })()
          )}
        </div>
      ),
    })
  }

  const debugControl =
    debugView === undefined ? (
      <DebugDot
        top={inRoom || narrow}
        state={launch.mock ? "mock core" : state}
        onOpen={() => setDebugView("inspector")}
        actions={[
          ...(simulateSave === undefined || room === undefined
            ? []
            : [
                {
                  label: "simulate a file save",
                  note: "the mock core posts an edit card and a duck's reaction in this channel",
                  run: () => simulateSave(room.id),
                },
              ]),
          ...(room === undefined
            ? []
            : [
                {
                  label: "clear chat",
                  note: `empties #${room.name} and starts its ducks' conversations over`,
                  run: () => {
                    void request("room.clear", { roomId: room.id }).then((cleared) => {
                      if (!cleared.ok) setNotice(cleared.error)
                    })
                  },
                },
              ]),
          {
            label: "log the store to the console",
            note: "every document the core has sent this window",
            run: () => console.log(store),
          },
        ]}
      />
    ) : null

  // Full-width views own their inner padding, leaving the shell's alert in the normal flow.
  const insetPage = !inRoom && !duckPage
  const inlineNavigation = inRoom && narrow
  const navigation = (
    <div className={inRoom ? "navigation channel-navigation" : "navigation"}>
      <Rail
        section={section}
        connection={state}
        detail={stateDetail}
        onSection={(next) => {
          setSection(next)
          setChannelListOpen(next === "channels" ? true : undefined)
          if (next === "channels" && !narrow) showSidebar(true)
        }}
      >
        {!inRoom && debugControl}
      </Rail>

      <Sidebar
        collapsed={!sidebarOpen}
        section={section}
        rooms={sidebarRooms}
        ducks={sidebarDucks}
        activeRoomId={roomId}
        onOpenRoom={openRoom}
        onCreateRoom={() => setCreating(true)}
        onOpenDuck={openDuck}
        onCreateDuck={createDuck}
        onToggleDuck={toggleEnabled}
        marketKind={marketKind}
        marketCounts={marketCountsOf(marketEntries)}
        onMarketKind={setMarketKind}
      />
    </div>
  )

  return (
    <PluginViews.Provider value={{ views, capabilities }}>
    {workspace.ownersUI}
    <View
      display={{ default: "grid", narrow: "flex" }}
      flexDirection="column"
      gridTemplateColumns={panelRoom ? `auto minmax(0,1fr) ${THREAD_PANEL_WIDTH}px` : "auto minmax(0,1fr)"}
      minHeight="100dvh"
      height={inRoom ? "100dvh" : undefined}
      gridTemplateRows={inRoom ? "auto minmax(0,1fr)" : undefined}
      backgroundColor={palette.paper}
    >
      {inRoom && (
        <RoomHeader
          name={room.name}
          searchItems={searchItems}
          commands={workspace.controllers}
          openCommands={openCommands}
          onSearch={setSearchOpen}
          navigation={
            <PanelToggle
              label="Toggle navigation"
              controls="channel-library"
              expanded={sidebarOpen}
              onClick={() => showSidebar(!sidebarOpen)}
            />
          }
        >
          {launch.mock && <small>Sample data</small>}
          <ChannelDucks
            members={channelDucks.filter((duck) => room.duckIds.includes(duck.id))}
            available={channelDucks.filter((duck) => !room.duckIds.includes(duck.id))}
            onAdd={(duckId) => void setInChannel(duckId, true)}
            onRemove={(duckId) => void setInChannel(duckId, false)}
            onOpen={openDuck}
            key={room.id}
          />

          <button type="button" onClick={() => {
            if (!window.confirm(`Delete #${room.name}? Its messages and pages will be deleted. Linked files will stay on disk.`)) return
            void request("room.delete", { roomId: room.id }).then((result) => {
              if (!result.ok) setNotice(result.error)
            })
          }}>Delete chat</button>
          {debugControl}
        </RoomHeader>
      )}
      {!inlineNavigation && navigation}

      <View
        flexDirection="column"
        minWidth={0}
        flexGrow={1}
        minHeight={0}
        flexBasis={inRoom ? 0 : "auto"}
        height={inRoom ? "auto" : { default: "100vh", narrow: "auto" }}
        overflowY={inRoom ? "hidden" : { default: "auto", narrow: "visible" }}
        overflowX={inRoom ? "hidden" : { default: "hidden", narrow: "visible" }}
        ref={(node) => {
          pageColumn.current = node as HTMLElement | null
        }}
        paddingTop={insetPage ? PAGE_TOP : 0}
        paddingBottom={0}
        paddingHorizontal={insetPage ? pageGutter : 0}
      >
        {/* One notice for every screen: settings and the library set it too, so it cannot live in
              the room branch alone (§F18). */}
        {notice === undefined ? null : (
          <div role="alert" className="app-notice">
            <span>{notice.message}</span>
            <button aria-label="Dismiss notice" onClick={() => setNotice(undefined)}>
              ×
            </button>
          </div>
        )}

        {spaces.picker && <BrowseFiles {...spaces.picker} home={home} />}
        {duckPage ? (
          duckEditor("page")
        ) : section === "library" ? (
          <LibraryPane
            skills={skillsOf(store)}
            plugins={pluginsOf(store)}
            busy={busy}
            onCreateSkill={(name, description) => {
              void request("skill.create", { name, description })
            }}
          />
        ) : section === "settings" && providersOpen && catalog !== undefined ? (
          <ProvidersPane
            catalog={catalog}
            settings={settings}
            found={found}
            duckModels={allDucks.map((spec) => spec.model)}
            open={providerId}
            busy={busy}
            onOpen={(next) => {
              setProviderId(next)
              if (next === undefined) void scanProviders()
            }}
            onScan={scanProviders}
            onRestart={restartProviders}
            onCheckUpdate={checkUpdates}
            onRegistrySearch={searchRegistry}
            onRegistryInstall={(source, entryId) => changeRegistry(source, entryId, true)}
            onRegistryRemove={(source, entryId) => changeRegistry(source, entryId, false)}
            onEntry={writeProviderEntry}
            onKey={writeKey}
            onLocalDetection={(on) => {
              if (settings !== undefined) writeSettings({ ...settings, localDetection: on })
            }}
            onDefaultModel={writeDefaultModel}
            onAddAgent={() => setAgent("new")}
            onEditAgent={(value) => setAgent(value)}
            onDeleteAgent={deleteAgent}
          />
        ) : section === "settings" ? (
          <SettingsPane
            settings={settings}
            providers={catalog?.providers ?? []}
            capabilities={capabilities}
            targets={saveTargets}
            home={store.header.home}
            definitionFolder={store.header.definitionFolder}
            busy={busy}
            onLoad={() => void refreshSettings()}
            onSave={writeSettings}
            onOpenProviders={(id) => {
              setProvidersOpen(true)
              setProviderId(id)
              void scanProviders()
            }}
          />
        ) : section === "market" ? (
          <MarketPane
            entries={marketEntries}
            kind={marketKind}
            installedDuckIds={allDucks.map((d) => d.id)}
            skills={skillsOf(store)}
            busy={marketBusy}
            error={marketError}
            inspection={marketInspection}
            onList={handleMarketList}
            onInspect={handleMarketInspect}
            onLook={handleMarketLook}
            onInstall={handleMarketInstall}
            onUninstall={handleMarketUninstall}
            onUpdate={handleMarketUpdate}
          />
        ) : room === undefined ? (
          <EmptyState
            kicker="room"
            line="no room open"
            note={
              launch.mock
                ? "the mock transport lists two rooms; a real core sends the project's own"
                : "the core sends the project's rooms when it answers the handshake"
            }
          />
        ) : (
          <section className="room-workspace" aria-label="Channel workspace">
            <ChatDock
              key={room.id}
              panels={panels}
              control={dock}
              active={panelOf(tab)}
              maximized={maximized}
              narrow={narrow}
              onActive={(key) => {
                const id = key === "files" ? filesTab?.id : key === "pages" ? pickedPage ?? key : key
                if (id) setTab(id)
              }}
            >
              <TabStrip
                afterChannelTabs={<PagesMenu key={room.id} {...directory} current={tab} />}
                tabs={stripTabs}
                tab={tab}
                onTab={(id) => id === "chat" ? selectTab({ tab: id, maximized: true }) : setTab(id)}
                status={tabStatus}
                onClearDot={(tabId) => setReadAt((current) => ({ ...current, [tabId]: Date.now() }))}
              />
              {inlineNavigation && navigation}
            </ChatDock>
            {!maximized && (
              <footer className="file-status" aria-label="Editor status">
                {workspace.status}
                {files.current && (
                  <Suspense fallback={null}>
                    <FileStatus file={files.current} host={workspace.editor} spaces={spaces} />
                  </Suspense>
                )}
              </footer>
            )}
          </section>
        )}
      </View>

      {panelRoom === undefined ? null : (
        <ThreadPanel
          parent={
            threadRoot === undefined
              ? undefined
              : {
                  author: authorOf(threadRoot.author, findDuck(store, threadRoot.author)),
                  when: clock(threadRoot.at),
                  excerpt: textOf(threadRoot.parts),
                }
          }
          roomName={panelRoom.name}
          topInset={0}
          review={discussion && { ...discussion, ...reviewControls }}
          replies={threadReplies}
          value={draftFor(thread).text}
          onChange={(text) => updateDraft({ text }, thread)}
          onReply={() => { if (thread !== undefined) void send(thread) }}
          onClose={() => setThread(undefined)}
        />
      )}

      {sheet === undefined || section === "library" ? null : duckEditor("sheet")}

      {leavingDuck && sheet !== undefined ? (
        <UnsavedDuckChangesDialog
          canSave={sheet.draft.name.trim().length > 0}
          busy={busy}
          onSave={() => void saveDuck()}
          onDiscard={() => {
            setLeavingDuck(false)
            setSheet(undefined)
          }}
          onKeepEditing={() => setLeavingDuck(false)}
        />
      ) : null}

      {/* A look at a catalog duck (§9): the sheet's own sections, showing what the source sent.
          It offers the same pickers an edit does, so the things it shows are the ones an edit
          would offer (§3). */}
      {look === undefined ? null : (
        <DuckSheet
          readOnly
          layout="dialog"
          draft={draftOf(look.spec)}
          capabilities={capabilities}
          skills={skills}
            providers={pickable}
          capabilityDefaults={settings?.capabilityDefaults ?? {}}
          busy={marketBusy}
          onCancel={() => setLook(undefined)}
          onAdd={() => {
            setLook(undefined)
            handleMarketInstall({ entryId: look.entryId })
          }}
        />
      )}

      {/* A custom agent is a settings entry, so the dialog only emits it; the write is here (§3, §11). */}
      {agent === undefined ? null : (
        <CustomAgentDialog
          agent={agent === "new" ? undefined : agent}
          busy={busy}
          onSubmit={saveAgent}
          onCancel={() => setAgent(undefined)}
        />
      )}

      {workshop === undefined ? null : (
        <Workshop
          duckName={findDuck(store, workshop.duckId)?.name ?? workshop.duckId}
          resolved={workshopResolved}
          changes={workshopChanges}
          records={workshopRecords}
          replay={workshopReplay}
          busy={busy}
          onResolve={handleWorkshopResolve}
          onRunChange={handleWorkshopRunChange}
          onClose={handleWorkshopClose}
        />
      )}

      {creating ? (
        <CreateChannel
          ducks={channelDucks}
          initialDuckIds={sidebarDucks.filter((duck) => duck.enabled).map((duck) => duck.id)}
          onCreate={createRoom}
          onClose={() => setCreating(false)}
        />
      ) : null}

      {/* No core is behind this page: it runs on sample data that lives in memory, so nothing a
          person does here is kept. It is said where it cannot be missed, in the page's own top
          margin, so it moves nothing. */}
      {launch.mock && !inRoom ? (
        <View
          role="status"
          position="fixed"
          top={0}
          left={292}
          right={0}
          height={PAGE_TOP - 2}
          zIndex={5}
          alignItems="center"
          justifyContent="center"
          backgroundColor={palette.warnBg}
          borderBottomWidth={1}
          borderBottomColor={palette.warnLine}
        >
          <Text
            fontFamily="mono"
            fontSize={9.5}
            lineHeight="12px"
            fontWeight="600"
            letterSpacing={0.4}
            color={palette.warnFg}
          >
            sample data, not the app · nothing here is saved and a refresh resets it · start the app with `bun
            run dev`
          </Text>
        </View>
      ) : null}

      {debugView === undefined ? null : (
        <DebugWorkspace
          view={debugView}
          onView={setDebugView}
          onClose={() => setDebugView(undefined)}
          snapshot={debugSnapshot}
          error={debugError}
          live={state === "live"}
        />
      )}
    </View>
    </PluginViews.Provider>
  )
}
