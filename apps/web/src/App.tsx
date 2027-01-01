import { lazy, Suspense } from "react"
import { ChatDock, type DockPanel } from "./ChatDock"
import { collapsePanel, useRoomLayout } from "./dock-layout"
import "./workspace.css"
import { usePluginWorkspace } from "./PluginWorkspace"
import { ROOM_TOOLS } from "./RoomTools"
import { Library as FileLibrary } from "./files/Library"
import { useFiles } from "./files/use-files"
import { useWorkspaces } from "./files/use-workspaces"
import "./files/workspaces.css"
import { type DirectoryPage, Pages, PagesMenu } from "./Pages"
import { CHANNEL_AGENT_ID } from "@duck/contracts"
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
  Surface,
  Tab,
  WatchTree,
} from "@duck/contracts"
import {
  type CustomAgent,
  type FoundProvider,
  FILES_TAB_TYPE,
  libraryPath,
  libraryFileId,
  directDuckId,
  isChannel,
  isChannelTab,
  isEnabled,
  isTriggerAvailable,
  type ModelRef,
  pickableProviders,
  readRoomLayout,
  reviewStates,
  roomKindOf,
  roomsOfKind,
  roomLabel,
  type ProviderCatalog,
  type ProviderEntry,
  type RegistryEntry,
  tabTypeOf,
  YOU_AUTHOR,
} from "@duck/contracts"
import type { PluginTabProps } from "@duck/ui"
import {
  authorOf,
  type MessageAuthorView,
  type ChannelDuck,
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
  shortPath,
  InlineSurface,
  IssueReport,
  LibraryPane,
  marketCountsOf,
  type MarketListKind,
  MarketPane,
  Message as MessageRow,
  MessageDuck,
  Markdown,
  PageHero,
  PluginTab,
  PluginViews,
  pageGutter,
  palette,
  ProvidersPane,
  Rail,
  RailItem,
  type RailSection,
  RoomHeader,
  PanelToggle,
  type RoomTab,
  SettingsPane,
  Drawer,
  Sidebar,
  type SidebarDirect,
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
  useSurfaceRead,
  View,
  ViewBoundary,
  Workshop,
  UnsavedDuckChangesDialog,
  UpdateControl,
} from "@duck/ui"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

import { type Launch, readLaunch } from "@duck/client"
import { type DuckEditor, draftOf, duckIdForSave, existingDuck, hasUnsavedChanges, newDuck, specOf } from "./duck-draft"
import { readDuckFile } from "./import-duck"
import { useCore } from "./connection/use-core"
import { ServerAccess, type WebSession } from "./connection/ServerAccess"
import { useDebugButton } from "./debug-button"
import { coreInstaller, shellInstaller, useAppUpdate } from "./update"
import { useWindowVisible } from "./window-visible"
import { ContextChip } from "./state/ContextChip"
import { useMessageDrafts } from "./state/drafts"
import { type LiveTurn, liveTurnsIn, partsOf } from "./state/live"
import {
  documentVersion,
  ducks,
  findDuck,
  isUnread,
  libraryFiles,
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
/** The chat on its own: what its tab shows, and what a channel with no page left open opens on. */
const CHAT_ALONE = { tab: "chat", maximized: true }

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
  version,
  surfaces,
  host,
}: {
  surfaceId: string
  version: number
  surfaces: readonly Surface[]
  host: InlineHost
}) {
  // Only a published surface visible in this room may trigger an exact historical read.
  const member = surfaces.find((item) => item.roomId === host.room.id && item.id === surfaceId && !item.draft)
  const view = member && host.views.find((candidate) => candidate.tabTypes.includes(tabTypeOf(member.renderer)))
  const { reply, error } = useSurfaceRead(host.send, view ? member : undefined, version)
  if (!view || error) return <Text>{`Surface ${surfaceId} · v${version} unavailable`}</Text>
  if (!reply) return <Text>{`Reading surface v${version}…`}</Text>
  const { surface } = reply
  const tab: Tab = {
    id: `inline_${surface.id}`,
    roomId: surface.roomId,
    duckId: surface.ownerDuckId,
    type: tabTypeOf(surface.renderer),
    renderer: surface.renderer,
    title: surface.title,
  }
  return (
    <InlineSurface surface={surface} versions={[]}>
      <PluginTab
        view={view}
        room={host.room}
        tab={tab}
        ducks={host.ducks}
        pagesOrigin={host.pagesOrigin}
        inline={reply}
        send={host.send}
        subscribe={host.subscribe}
      />
    </InlineSurface>
  )
}

/** The page's top padding; what sticks to the top of a channel covers it (§4). */
const PAGE_TOP = 22

/** The surface a tab shows: its own when the tab names one, else its duck's tab surface (§6). */
function surfaceOfTab(surfaces: readonly Surface[], tab: Tab): Surface | undefined {
  let latest: Surface | undefined
  for (const item of surfaces) {
    if (item.roomId !== tab.roomId || item.draft) continue
    const matches = tab.surfaceId === undefined
      ? item.placement === "tab" && item.ownerDuckId === tab.duckId && tabTypeOf(item.renderer) === tab.type
      : item.id === tab.surfaceId
    if (matches && (!latest || item.version > latest.version)) latest = item
  }
  return latest
}

const FileEditor = lazy(() => import("./files/FileEditor"))
const FileStatus = lazy(() => import("./files/FileStatus"))

/**
 * Who an author id names in one channel. The channel's own agent is no duck of the library: it is
 * shown as the channel itself, by the channel's name.
 */
function authorIn(room: Room | undefined, store: Parameters<typeof findDuck>[0], id: string): MessageAuthorView {
  return id === CHANNEL_AGENT_ID && room
    ? { kind: "duck", name: `#${room.name}`, tint: "duck", role: "channel" }
    : authorOf(id, findDuck(store, id))
}

export function App() {
  const [launch] = useState(() =>
    document.querySelector('base[data-storage="production"]') ? undefined : readLaunch(window.location.href),
  )
  if (launch) return <Workspace launch={launch} />
  return (
    <ServerAccess>
      {(verified, session) => <Workspace launch={verified} session={session} />}
    </ServerAccess>
  )
}

/** What follows the duck editor once it closes: another duck in it, a step to take, or nothing. */
interface DuckExit {
  next?: DuckEditor
  then?: () => void
}

/** The web client with its room, log, tabs and ducks. */
function Workspace({ launch, session }: { launch: Launch; session?: WebSession }) {
  // Destructured so a dependency list can name one stable callback: the hook's
  // return object is rebuilt every render.
  const { store, live, state, stateDetail, views, request, invoke, send: pluginSend, subscribe, onPrivate, simulateSave } = useCore(launch)

  // A verified server session can open Settings before the first workspace snapshot arrives.
  const storageMode = store.header.storageMode ?? (session ? "production" : "local")
  const { onExpired, onDisconnect } = session ?? {}
  useLayoutEffect(() => {
    if (state === "refused") onExpired?.()
    if (state === "offline") onDisconnect?.()
  }, [onExpired, onDisconnect, state])

  const [section, setSection] = useState<RailSection>(session?.openSettings ? "settings" : "channels")
  const [roomId, setRoomId] = useState<string | undefined>(undefined)
  /** A room the core answered with, to open as soon as its document is here. */
  const [arriving, setArriving] = useState<string>()
  // Choosing a room view can enlarge a panel. Focusing a panel in the split never does.
  const [{ tab, maximized }, selectTab] = useState<{ tab: string; maximized?: boolean }>(CHAT_ALONE)
  const [pickedPage, setPickedPage] = useState<string>()
  /**
   * The page each channel reopens on: the last one the person opened there, until they press its
   * chat tab. Files is never reopened; it shows only when asked for.
   */
  const reopenOn = useRef(new Map<string, string>())
  const { narrow } = useMedia()
  const [channelListOpen, setChannelListOpen] = useState<boolean>()
  const [searchOpen, setSearchOpen] = useState(false)
  const openCommands = useRef<() => void>(null)
  /** The watch list as the core answered it: each entry, its kind, and the files it covers (§6). */
  const [tree, setTree] = useState<WatchTree | undefined>(undefined)
  const [creating, setCreating] = useState(false)
  const [reporting, setReporting] = useState(false)
  /** The dialog that picks the duck to message is open. */
  const [choosingDuck, setChoosingDuck] = useState(false)
  const [watchRevision, refreshWatches] = useState(0)
  const [thread, setThread] = useState<string | undefined>(undefined)
  const [pane, setDuckPane] = useState<{
    sheet?: DuckEditor
    /** A switch to another duck must protect the current draft just like closing the editor. */
    leavingDuck?: DuckExit
  }>({})
  const { sheet, leavingDuck } = pane
  /** The pane as it is now: an import asks to leave the draft only after its file was read. */
  const duckPane = useRef(pane)
  duckPane.current = pane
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
  const debugButton = useDebugButton()
  const windowVisible = useWindowVisible()
  /**
   * The newer build of the app, while there is one; the rail keeps it in view until it is
   * installed. The desktop shell replaces its own copy, and a page in a browser asks the core.
   */
  const findInstaller = useCallback(async () => (await shellInstaller()) ?? coreInstaller(invoke), [invoke])
  const appUpdate = useAppUpdate(findInstaller)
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
  const labelOf = (item: Room) => roomLabel(item, (duckId) => findDuck(store, duckId)?.name)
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
    .map((turn) => authorIn(room, store, turn.duckId))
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
  const onFiles = filesTab !== undefined && !dock.layout.collapsed.includes("files")
  const catalogFiles = useMemo(() => libraryFiles(store), [store.documents])
  const files = useFiles(request, roomId, section === "channels" && onFiles, storageMode, catalogFiles)
  const { local } = files.library
  const { draftFor, updateDraft, post } = useMessageDrafts(roomId, request, files.flush)
  const { text: draft, refs, context } = draftFor()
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
    if (panel === "pages") {
      // "pages" itself is the directory, which is no page to come back to.
      const page = id === "pages" ? undefined : id
      setPickedPage(page)
      if (page !== undefined && roomId !== undefined) reopenOn.current.set(roomId, page)
    }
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


  /** Every arrival at a channel comes through here: it opens on the page left open there, or its chat. */
  const showRoom = (next: string | undefined) => {
    const target = allRooms.find((item) => item.id === next)
    // A page whose panel was folded away since has been closed.
    const closed = target !== undefined && readRoomLayout(target)?.collapsed.includes("pages")
    const page = next === undefined || closed ? undefined : reopenOn.current.get(next)
    setRoomId(next)
    setPickedPage(page)
    selectTab(page === undefined ? CHAT_ALONE : { tab: page })
  }

  // The core pushes the project's rooms; the first one opens itself.
  useEffect(() => {
    if (roomId !== undefined && allRooms.some((item) => item.id === roomId)) return
    showRoom(allRooms[0]?.id)
  }, [roomId, allRooms])

  useEffect(() => {
    if (roomId === undefined) return
    // The core marks a room read as it opens it, which lifts its dot and its tabs' (§1, §4).
    void request("room.open", { roomId })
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

  // Read both halves of the model picker once on connection, then on each visit to Settings.
  const refreshModels = useCallback(() => {
    if (state !== "live") return
    void refreshCatalog()
    void refreshSettings()
  }, [state, refreshCatalog, refreshSettings])

  useEffect(refreshModels, [refreshModels])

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
  const attachedCount = activeLegacy.length + spaces.linked.length + files.library.linked.length
  const watched = [...activeLegacy, ...spaces.marked]
  const home = store.header.home
  // Disk changes already arrive as edit cards. Only those cards invalidate the expanded folders.
  const lastEdit = messages.findLast((message) => message.parts.some((part) => part.type === "data-edit"))
  const revision = JSON.stringify([watchRevision, lastEdit?.id])
  const watchKey = JSON.stringify([legacy, ...spaces.linked.map(({ id, watches }) => [id, watches])])
  const refreshTree = useCallback(() => refreshWatches((held) => held + 1), [])

  // A watch snapshot is a small list of explicit marks plus any older watch entries.
  useEffect(() => {
    if (!local || (!onFiles && !searchOpen) || roomId === undefined || !inRoom || state !== "live") return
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
  }, [local, onFiles, searchOpen, roomId, request, watchKey, inRoom, state, revision, refreshTree])
  const openRoom = (next: string) => {
    setArriving(undefined)
    showRoom(next)
    setSection("channels")
    setTree(undefined)
    setChannelListOpen(undefined)
    setThread(undefined)
  }

  // A reply can come before the patch that carries its room. Opening waits for the document, or the
  // first room would take the place of one that is not listed yet.
  useEffect(() => {
    if (arriving !== undefined && allRooms.some((item) => item.id === arriving)) openRoom(arriving)
  }, [arriving, allRooms])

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
    setArriving(made.payload.id)
    return undefined
  }

  /** Opens the direct message with a duck; the core makes it the first time. */
  const messageDuck = async (duckId: string) => {
    setNotice(undefined)
    const opened = await request("room.direct.open", { duckId })
    if (opened.ok) setArriving(opened.payload.id)
    else setNotice(opened.error)
  }

  /** Adds a duck to the open channel, or takes it out. */
  const setInChannel = async (duckId: string, inChannel: boolean, target = room?.id) => {
    if (target === undefined) return
    const saved = await request(inChannel ? "room.roster.add" : "room.roster.remove", {
      roomId: target,
      duckId,
    })
    if (!saved.ok) setNotice(saved.error)
  }

  /** Switches a duck on or off in the library: whether it joins a new channel by itself. */
  const toggleEnabled = async (duckId: string) => {
    const spec = findDuck(store, duckId)
    if (spec === undefined || spec.bundled) return
    const saved = await request("duck.save", {
      duckId,
      expectedVersion: documentVersion(store, "duck-spec", duckId),
      spec: { ...spec, enabled: !isEnabled(spec) },
    })
    if (!saved.ok) setNotice(saved.error)
  }

  const writeSettings = async (next: Settings): Promise<boolean> => {
    setBusy(true)
    const replied = await request("settings.set", { settings: next })
    setBusy(false)
    if (!replied.ok) setNotice(replied.error)
    else void refreshSettings()
    return replied.ok
  }

  /** A key edit must never resubmit a previous copy of the settings document. */
  const writeKey = async (provider: string, value: string | null): Promise<boolean> => {
    setBusy(true)
    try {
      const replied = await request("providers.key.set", { provider, value })
      if (!replied.ok) setNotice(replied.error)
      else await refreshCatalog()
      return replied.ok
    } finally {
      setBusy(false)
    }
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
    if (!local) return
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
      if (replied.ok) refreshModels()
      else setNotice(replied.error)
    })
  }

  // Versions belong to one saved definition. Ignore replies for ducks no longer open.
  const versionedDuck = sheet?.bundled ? undefined : sheet?.duckId
  useEffect(() => {
    setVersions([])
    if (!versionedDuck) return
    let current = true
    void request("duck.versions", { duckId: versionedDuck }).then((listed) => {
      if (current && listed.ok) setVersions(listed.payload.versions)
    })
    return () => { current = false }
  }, [request, versionedDuck, sheet?.expectedVersion])

  const leaveDuck = ({ next, then }: DuckExit = {}) => {
    setDuckPane({ sheet: next })
    then?.()
  }

  const requestDuckExit = (exit: DuckExit = {}) => {
    if (busy) return
    const { sheet: open } = duckPane.current
    if (open && hasUnsavedChanges(open)) setDuckPane({ sheet: open, leavingDuck: exit })
    else leaveDuck(exit)
  }

  const openDuck = (duckId: string) => {
    const spec = findDuck(store, duckId)
    if (!spec || sheet?.duckId === duckId) return
    requestDuckExit({ next: existingDuck(spec, documentVersion(store, "duck-spec", duckId)) })
  }

  const createDuck = (spec?: DuckSpec) => {
    // Only a channel takes another duck.
    requestDuckExit({ next: newDuck(allDucks, spec, inRoom && isChannel(room) ? room.id : undefined) })
  }

  const importDuck = async (file: File) => {
    const read = await readDuckFile(file)
    if (!read.ok) return read.message
    createDuck(read.spec)
  }

  const canSaveDuck = sheet && !sheet.bundled && sheet.draft.name.trim().length > 0
    && sheet.draft.routines.every(({ on }) => isTriggerAvailable(on.kind, storageMode))

  const saveDuck = async () => {
    if (!sheet || busy || !canSaveDuck) return
    const id = duckIdForSave(sheet, allDucks)
    setBusy(true)
    const saved = await request("duck.save", {
      duckId: id,
      expectedVersion: sheet.expectedVersion,
      spec: specOf(sheet.draft, id),
    })
    if (saved.ok && sheet.addToRoom) await setInChannel(id, true, sheet.addToRoom)
    setBusy(false)
    if (!saved.ok) {
      setNotice(saved.error)
      return
    }
    leaveDuck(leavingDuck)
  }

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
    if (!sheet || sheet.bundled || busy || !sheet.duckId) return
    setBusy(true)
    const rolled = await request("duck.rollback", {
      duckId: sheet.duckId,
      version,
      expectedVersion: sheet.expectedVersion,
    })
    setBusy(false)
    if (!rolled.ok) {
      setNotice(rolled.error)
      return
    }
    setDuckPane({ sheet: existingDuck(rolled.payload.spec, rolled.payload.version) })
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
  // What arrives in the room on screen is read as it lands. Only the client knows that the person
  // is looking: the core sees a room held open behind another page or in a hidden window too (§4).
  const readingUnread = inRoom && windowVisible && state === "live" && listings.get(room.id)?.unread === true
  const newestAt = messages.at(-1)?.at
  useEffect(() => {
    if (readingUnread && roomId !== undefined) void request("room.read", { roomId })
  }, [request, roomId, readingUnread, newestAt])
  const sidebarRoom = (item: Room): SidebarRoom => {
    const listing = listings.get(item.id)
    return {
      id: item.id,
      name: item.name,
      preview: listing?.preview ?? "nothing yet",
      count: listing?.count ?? 0,
      unread: listing?.unread ?? false,
    }
  }
  const sidebarChannels = roomsOfKind(allRooms, "channel").map(sidebarRoom)
  const sidebarDirects: SidebarDirect[] = roomsOfKind(allRooms, "direct").map((item) => ({
    ...sidebarRoom(item),
    name: labelOf(item),
    tint: tintOf(findDuck(store, directDuckId(item))?.color ?? ""),
  }))

  const sidebarDucks: SidebarDuck[] = allDucks.map((spec) => ({
    id: spec.id,
    name: spec.name,
    title: spec.title,
    description: spec.description,
    tint: tintOf(spec.color),
    bundled: spec.bundled,
    enabled: isEnabled(spec),
  }))
  const channelDucks: ChannelDuck[] = sidebarDucks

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
    files, linked: [...spaces.linked, ...files.library.workspaces], live: state === "live", send: pluginSend, invoke, subscribe, onPrivate,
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
      const author = authorIn(room, store, item.author)
      return {
        author,
        text: textOf(item.parts),
        refs: item.refs,
        when: clock(item.at),
        deliveries: item.deliveries,
      }
    })

  /** The channel the thread's column draws for, and nothing while no thread is open (§6). */
  const panelRoom = section === "channels" && threadRoot !== undefined ? room : undefined


  /** The duck editor: a page of its own in the library, a sheet over a channel anywhere else. */
  const duckEditor = (layout: "sheet" | "page") => {
    if (!sheet) return null
    const mode = sheet.bundled ? {
      readOnly: true as const,
      onCustomize: () => createDuck(specOf(sheet.draft, sheet.duckId)),
    } : {
      versions,
      onChange: (patch: Partial<DuckDraft>) => setDuckPane((current) => {
        if (!current.sheet) return current
        const draft = { ...current.sheet.draft, ...patch }
        return { ...current, sheet: { ...current.sheet, draft } }
      }),
      onSave: () => void saveDuck(),
      onExport: () => void exportDuck(),
      onRollback: (version: number) => void rollbackDuck(version),
    }
    return (
      <DuckSheet
        {...mode}
        key={sheet.duckId || sheet.suggestedId}
        storageMode={storageMode}
        layout={layout}
        draft={sheet.draft}
        capabilities={capabilities}
        skills={skills}
        providers={pickable}
        capabilityDefaults={settings?.capabilityDefaults ?? {}}
        memories={memoriesOf(store, sheet.duckId)}
        onMemories={(entries) => {
          void request("duck.memory.set", { duckId: sheet.duckId, entries }).then((set) => {
            if (!set.ok) setNotice(set.error)
          })
        }}
        busy={busy}
        onMessage={sheet.duckId ? () => requestDuckExit({ then: () => void messageDuck(sheet.duckId) }) : undefined}
        onCancel={() => requestDuckExit()}
      />
    )
  }

  const visibleFiles = [...new Set([
    ...entries.flatMap((entry) => entry.files.map((file) => file.path)),
    ...files.library.linked.map(libraryPath),
    ...files.tabs.flatMap(file => libraryFileId(file.path) ? [] : [file.path]),
  ])]
  const threadDraft = draftFor(thread)
  /** What the channel's composer and the thread's share: both write to this room. */
  const composing = {
    hint: "enter sends · shift+enter for a new line",
    disabled: state !== "live",
    ducks: roomDucks.map((duck) => ({
      id: duck.id,
      name: duck.spec?.name ?? duck.id,
      role: duck.spec?.title ?? "duck",
    })),
    files: [...new Set([...watched, ...visibleFiles])],
    home,
    onOpenFiles: filesTab && (() => setTab(filesTab.id)),
  }
  const searchItems = searchOpen
    ? [
        ...directory.pages.map((page) => ({
          name: page.title || page.type,
          kind: "Page",
          open: () => directory.open(page.id),
        })),
        ...visibleFiles.map((path) => ({
          name: shortPath(path, home),
          kind: "File",
          open: () => {
            if (filesTab) setTab(filesTab.id)
            void files.open(path)
          },
        })),
      ]
    : []
  const renderSurface = (surfaceId: string, version: number) => room && (
    <SurfaceInline
      surfaceId={surfaceId}
      version={version}
      surfaces={surfaces}
      host={{ views, room, ducks: allDucks, pagesOrigin: launch.pagesOrigin, send: pluginSend, subscribe }}
    />
  )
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
                author={authorIn(room, store, message.author)}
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
                renderSurface={renderSurface}
              />
            ))}
            {writing.map((turn) => (
              <MessageRow
                key={`live-${turn.turnId}`}
                message={liveMessageOf(turn)}
                author={authorIn(room, store, turn.duckId)}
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
                renderSurface={renderSurface}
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
        placeholder={`Message ${labelOf(room)}`}
        {...composing}
        refs={refs}
        onRefsChange={(refs) => updateDraft({ refs })}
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
        <section className="workspace-chat" aria-label="Chat">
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
                if (local && selection && selection.to > selection.from) {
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
                    roomLabel={labelOf(room)}
                    title="nothing here yet"
                    deck="The duck that owns this tab has not written into it."
                    owner={{
                      name: findDuck(store, activeTab.duckId)?.name ?? "duck",
                      tint: "duck",
                    }}
                    meta={[{ k: "room", v: labelOf(room) }]}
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
    debugView === undefined && debugButton.visible ? (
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
                  note: "the mock core posts an edit card and a duck's reaction in this chat",
                  run: () => simulateSave(room.id),
                },
              ]),
          ...(room === undefined
            ? []
            : [
                {
                  label: "clear chat",
                  note: `empties ${labelOf(room)} and starts its ducks' conversations over`,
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
  // A chat on a narrow screen has no room for the sidebar, so it opens over the page.
  const drawer = inRoom && narrow
  const RoomTools = ROOM_TOOLS[roomKindOf(room)]
  const navigation = (
    <div className={inRoom ? "navigation channel-navigation" : "navigation"}>
      <Rail
        section={section}
        market={local}
        connection={state}
        detail={stateDetail}
        onSection={(next) => {
          if (next === "settings" && next !== section) refreshModels()
          setSection(next)
          setChannelListOpen(next === "channels" ? true : undefined)
          if (next === "channels" && !narrow) showSidebar(true)
        }}
      >
        {appUpdate && <UpdateControl {...appUpdate} top={narrow} />}
        {!inRoom && debugControl}
        <RailItem
          label="report a bug or ask for a feature"
          icon={["M5 17V3.5", "M5 4h10l-2.4 3.5L15 11H5"]}
          onPress={() => {
            // The drawer is a modal dialog: anything opened while it is up would lie under it.
            if (drawer) setChannelListOpen(undefined)
            setReporting(true)
          }}
        />
      </Rail>

      <Sidebar
        storageMode={storageMode}
        collapsed={!sidebarOpen}
        drawer={drawer}
        section={section}
        channels={sidebarChannels}
        directs={sidebarDirects}
        ducks={sidebarDucks}
        activeRoomId={roomId}
        onOpenRoom={openRoom}
        onCreateRoom={() => {
          // The form opens over the page, which a modal drawer would cover.
          if (drawer) setChannelListOpen(undefined)
          setCreating(true)
        }}
        onCreateDirect={() => {
          if (drawer) setChannelListOpen(undefined)
          setChoosingDuck(true)
        }}
        onOpenDuck={openDuck}
        onCreateDuck={createDuck}
        onImportDuck={importDuck}
        onToggleDuck={toggleEnabled}
        marketKind={marketKind}
        marketCounts={marketCountsOf(marketEntries)}
        onMarketKind={setMarketKind}
      />
    </div>
  )

  if (session && state === "refused") return null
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
          title={labelOf(room)}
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
          <RoomTools
            key={room.id}
            room={room}
            label={labelOf(room)}
            ducks={channelDucks}
            files={files}
            request={request}
            report={setNotice}
            onOpenDuck={openDuck}
            channel={{
              catalog,
              onMember: (duckId, member) => void setInChannel(duckId, member),
              onCreateDuck: createDuck,
              onImportDuck: importDuck,
            }}
          />
          {debugControl}
        </RoomHeader>
      )}
      {drawer ? (
        <Drawer open={sidebarOpen} label="Navigation" onClose={() => showSidebar(false)}>{navigation}</Drawer>
      ) : navigation}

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
            ducks={sidebarDucks}
            onOpenDuck={openDuck}
            skills={skillsOf(store)}
            plugins={pluginsOf(store)}
            busy={busy}
            onCreateSkill={local ? (name, description) => {
              void request("skill.create", { name, description })
            } : undefined}
          />
        ) : section === "settings" && providersOpen && catalog !== undefined ? (
          <ProvidersPane
            storageMode={storageMode}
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
            account={session}
            debugButton={debugButton.setting}
            storageMode={storageMode}
            settings={settings}
            providers={catalog?.providers ?? []}
            capabilities={capabilities}
            targets={saveTargets}
            home={store.header.home}
            definitionFolder={store.header.definitionFolder}
            busy={busy || state !== "live"}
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
          <section className="empty-channels">
            <h2>{catalogFiles.length ? "File library" : "Create a channel"}</h2>
            {!catalogFiles.length && <p>Add a channel to start chatting and editing files.</p>}
            <button type="button" onClick={() => setCreating(true)}>New channel</button>
            {catalogFiles.length > 0 && <FileLibrary files={files} />}
          </section>
        ) : (
          <section className="room-workspace" aria-label="Chat workspace">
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
                onTab={(id) => {
                  if (id !== "chat") return setTab(id)
                  // Going back to the chat closes the page this channel would have reopened.
                  reopenOn.current.delete(room.id)
                  selectTab(CHAT_ALONE)
                }}
                status={tabStatus}
                onClearDot={(tabId) => setReadAt((current) => ({ ...current, [tabId]: Date.now() }))}
              />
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
          key={thread}
          parent={
            threadRoot === undefined
              ? undefined
              : {
                  author: authorIn(room, store, threadRoot.author),
                  when: clock(threadRoot.at),
                  excerpt: textOf(threadRoot.parts),
                }
          }
          roomLabel={labelOf(panelRoom)}
          topInset={0}
          review={discussion && { ...discussion, ...reviewControls }}
          replies={threadReplies}
          composer={{
            ...composing,
            value: threadDraft.text,
            onChange: (text) => updateDraft({ text }, thread),
            onSend: () => { if (thread !== undefined) void send(thread) },
            refs: threadDraft.refs,
            onRefsChange: (refs) => updateDraft({ refs }, thread),
            // Narrow, the panel lies over the page, so files opened from it would stay out of sight.
            onOpenFiles: narrow ? undefined : composing.onOpenFiles,
          }}
          onClose={() => setThread(undefined)}
        />
      )}

      {sheet === undefined || section === "library" ? null : duckEditor("sheet")}

      {leavingDuck && sheet !== undefined ? (
        <UnsavedDuckChangesDialog
          canSave={!!canSaveDuck}
          busy={busy}
          onSave={() => void saveDuck()}
          onDiscard={() => leaveDuck(leavingDuck)}
          onKeepEditing={() => setDuckPane({ sheet })}
        />
      ) : null}

      {/* A look at a catalog duck (§9): the sheet's own sections, showing what the source sent.
          It offers the same pickers an edit does, so the things it shows are the ones an edit
          would offer (§3). */}
      {look === undefined ? null : (
        <DuckSheet
          storageMode={storageMode}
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

      {reporting ? (
        <IssueReport onClose={() => setReporting(false)} openPage={(url) => window.open(url, "_blank", "noopener")} />
      ) : null}

      {creating ? (
        <CreateChannel
          ducks={channelDucks}
          initialDuckIds={sidebarDucks.filter((duck) => duck.enabled).map((duck) => duck.id)}
          onCreate={createRoom}
          onClose={() => setCreating(false)}
        />
      ) : null}

      {choosingDuck ? (
        <MessageDuck
          ducks={sidebarDucks}
          onMessage={(duckId) => {
            setChoosingDuck(false)
            void messageDuck(duckId)
          }}
          onClose={() => setChoosingDuck(false)}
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
