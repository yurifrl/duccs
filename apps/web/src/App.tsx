import type {
  ChangeRecord,
  CommandName,
  CommandPayloads,
  CommandReplies,
  DuckSpec,
  FileMatch,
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
} from "@duck/contracts"
import {
  type CustomAgent,
  type FoundProvider,
  isEnabled,
  isSystem,
  MODEL_DRIVER_ID,
  type ModelRef,
  pickableProviders,
  type ProviderCatalog,
  type ProviderEntry,
  type RegistryEntry,
  SEARCH_DEBOUNCE_MS,
  type SettingsKeyWrite,
  tabTypeOf,
} from "@duck/contracts"
import type { PluginTabProps } from "@duck/ui"
import {
  type ChannelDuck,
  ChannelDucks,
  Composer,
  type ComposerRef,
  CreateChannel,
  CustomAgentDialog,
  DebugDot,
  debounce,
  type DuckDraft,
  DuckSheet,
  EmptyState,
  FileDock,
  type FileSuggestion,
  FilesPane,
  type FindSurfaceFn,
  InlineSurface,
  LibraryPane,
  marketCountsOf,
  type MarketListKind,
  MarketPane,
  type MessageAuthorView,
  Message as MessageRow,
  PageHero,
  PluginTab,
  pageGutter,
  palette,
  ProvidersPane,
  Rail,
  RAIL_BAR_HEIGHT,
  type RailSection,
  type RequestFn,
  RoomHeader,
  type RoomTab,
  SettingsPane,
  shortPath,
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
  type ThreadReply,
  type Tint,
  useSurface,
  View,
  ViewBoundary,
  Workshop,
} from "@duck/ui"
import { useCallback, useEffect, useMemo, useState } from "react"

import { readLaunch } from "./connection/launch"
import { useCore } from "./connection/use-core"
import { type LiveTurn, liveTurnsIn, partsOf } from "./state/live"
import {
  ducks,
  findDuck,
  findSurface,
  isUnread,
  memoriesOf,
  messagesOfRoom,
  pluginsOf,
  rooms,
  roomListings,
  type Store,
  skillsOf,
  surfacesOfRoom,
  tabsOfRoom,
  unreadOfRoom,
  watchOf,
} from "./state/store"

const TINTS: Tint[] = ["duck", "syn", "dat", "wat", "can", "htm", "tra", "edg", "arc"]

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
  tabNames: {},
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

/** Who a duck id names, as the room shows it: the spec's name, colour and role. */
function authorOfId(store: Store, id: string): MessageAuthorView {
  const spec = findDuck(store, id)
  return {
    name: spec?.name ?? id,
    tint: spec ? tintOf(spec.color) : "duck",
    ...(spec?.title ? { role: spec.title } : {}),
    blind: spec?.blind === true,
  }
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

function tintOf(color: string): Tint {
  const named = TINTS.find((tint) => TINT_HEX[tint] === color.toLowerCase())
  return named ?? "duck"
}

const TINT_HEX: Record<string, string> = {
  duck: "#2e6a4e",
  syn: "#8a5a24",
  dat: "#2f5d7c",
  wat: "#7b5b2e",
  can: "#6b4a86",
  htm: "#8a4a6b",
  tra: "#8d4a3d",
  edg: "#5a6b31",
  arc: "#9a7b3f",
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

function clock(at: number): string {
  const date = new Date(at)
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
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

function dirOf(path: string): string {
  const cut = path.lastIndexOf("/")
  return cut === -1 ? "./" : path.slice(0, cut)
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
    tabNames: { ...spec.tabs.names },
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
    tabs: {
      names: Object.fromEntries(
        Object.entries(draft.tabNames)
          .map(([type, name]) => [type, name.trim()] as const)
          .filter(([, name]) => name.length > 0),
      ),
    },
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

/** The web client: one room, its log, its tabs, and the ducks that write them. */
export function App() {
  const launch = useMemo(() => readLaunch(window.location.href), [])
  // Destructured so a dependency list can name one stable callback: the hook's
  // return object is rebuilt every render.
  const { store, live, state, stateDetail, views, request, subscribe, simulateSave } = useCore(launch)

  const [section, setSection] = useState<RailSection>("channels")
  const [roomId, setRoomId] = useState<string | undefined>(undefined)
  const [tab, setTab] = useState<string>("chat")
  const [draft, setDraft] = useState("")
  const [refs, setRefs] = useState<ComposerRef[]>([])
  const [dock, setDock] = useState(false)
  const [creating, setCreating] = useState(false)
  const [query, setQuery] = useState("")
  const [hits, setHits] = useState<FileMatch[]>([])
  const [picking, setPicking] = useState(false)
  const [thread, setThread] = useState<string | undefined>(undefined)
  const [sheet, setSheet] = useState<
    { editing: boolean; duckId: string; draft: DuckDraft } | undefined
  >(undefined)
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

  // The link is what a command travels on, so the first read waits for it: asking before the socket
  // opens is a command that only answers "not connected" (§11).
  useEffect(() => {
    if (state !== "live") return
    void (async () => {
      const replied = await request("save.targets", {})
      if (replied.ok) setSaveTargets(replied.payload.targets)
    })()
  }, [state, request])

  // Plugin views send commands through the same wire, unwrapping the reply (§6).
  const pluginSend = useCallback(
    <K extends CommandName>(type: K, payload: CommandPayloads[K]): Promise<CommandReplies[K]> => {
      return request(type, payload).then((result) => {
        if (!result.ok) throw new Error(result.error.message)
        return result.payload
      })
    },
    [request],
  )

  const allRooms = rooms(store)
  const allDucks = ducks(store)
  const room = allRooms.find((item) => item.id === roomId)
  const messages = messagesOfRoom(store, roomId)
  const turns = roomId === undefined ? [] : liveTurnsIn(live, roomId)
  // A turn with nothing written yet is a duck thinking: it is named in the line over the
  // composer, and gets a row of its own only once it writes, so a duck that stays silent
  // never opens one.
  const writing = turns.filter((turn) => partsOf(turn).length > 0)
  const thinking = turns
    .filter((turn) => partsOf(turn).length === 0)
    .map((turn) => authorOfId(store, turn.duckId))
  const roomDucks = useMemo(
    () => (room?.duckIds ?? []).map((id) => ({ id, spec: findDuck(store, id) })),
    [room, store],
  )
  const names = roomDucks.map((duck) => duck.spec?.name ?? duck.id)
  const unread = unreadOfRoom(store, roomId)
  const roomTabs = tabsOfRoom(store, roomId)
  const surfaces = surfacesOfRoom(store, roomId)

  // The core pushes the project's rooms; the first one opens itself.
  useEffect(() => {
    if (roomId !== undefined || allRooms.length === 0) return
    setRoomId(allRooms[0].id)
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

  const watched = watchOf(store, roomId)?.paths ?? []
  /** The core's home folder, so a path reads as `~/…` here (§7, §11). */
  const home = store.header.home

  const openRoom = (next: string) => {
    setRoomId(next)
    setSection("channels")
    setTab("chat")
    setDock(false)
    setRefs([])
    setThread(undefined)
  }

  const send = async () => {
    if (roomId === undefined) return
    const text = draft.trim()
    if (text.length === 0 && refs.length === 0) return
    setDraft("")
    setRefs([])
    const posted = await request("message.post", {
      roomId,
      text,
      ...(refs.length === 0
        ? {}
        : {
            refs: refs.map((ref) => ({ kind: ref.kind === "duck" ? "duck" : "file", id: ref.id })),
          }),
    })
    if (!posted.ok) setNotice(posted.error)
  }

  /**
   * The files search (§7): the text shows at once and the core is asked once the person
   * pauses, with the last text typed. The snippet list is what that answer left.
   */
  const searchSoon = useMemo(
    () =>
      debounce(SEARCH_DEBOUNCE_MS, (text: string) => {
        if (roomId === undefined) return
        void request("files.search", { roomId, query: text }).then((found) => {
          if (found.ok) setHits(found.payload.matches)
        })
      }),
    [roomId, request],
  )

  // A search still waiting when the room changes or the page goes away asks nothing.
  useEffect(() => () => searchSoon.cancel(), [searchSoon])

  const search = (text: string) => {
    setQuery(text)
    searchSoon(text)
  }

  const setWatch = async (paths: string[]) => {
    if (roomId === undefined) return
    const saved = await request("watch.set", { roomId, paths })
    if (!saved.ok) {
      setNotice(saved.error)
      return
    }
    setDock(true)
  }

  /**
   * The machine's own file dialog, opened by the core (§7): the page asks for it
   * and the watcher plugin runs it, so no picker is drawn here. What the person
   * chose joins the room's watch list in one `watch.set`; a cancel adds nothing.
   */
  const pick = async () => {
    if (roomId === undefined || picking) return
    setPicking(true)
    const picked = await request("files.pick", { roomId })
    setPicking(false)
    if (!picked.ok) {
      setNotice(picked.error)
      return
    }
    if (picked.payload.paths.length === 0) return
    await setWatch([...watched, ...picked.payload.paths])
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
    setSheet({ editing: true, duckId, draft: draftOf(findDuck(store, duckId)) })
    void (async () => {
      const listed = await request("duck.versions", { duckId })
      if (listed.ok) setVersions(listed.payload.versions)
    })()
  }

  const createDuck = () => setSheet({ editing: false, duckId: "", draft: { ...BLANK } })

  const saveDuck = useCallback(async () => {
    if (sheet === undefined || busy) return
    const id = sheet.duckId || slugOf(sheet.draft.name)
    if (id.length === 0 || sheet.draft.name.trim().length === 0) return
    setBusy(true)
    const saved = await request("duck.save", {
      duckId: id,
      spec: specOf(sheet.draft, id, findDuck(store, id)),
    })
    setBusy(false)
    if (!saved.ok) {
      setNotice(saved.error)
      return
    }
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
    const rolled = await request("duck.rollback", { duckId: sheet.duckId, version })
    if (!rolled.ok) {
      setNotice(rolled.error)
      return
    }
    setSheet({ ...sheet, draft: draftOf(rolled.payload) })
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
      void request("market.update", { entryId }).then((replied) => {
        setMarketBusy(false)
        if (!replied.ok) setMarketError(replied.error.message)
      })
    },
    [request],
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

  const authorOf = (message: Message): MessageAuthorView | undefined =>
    message.author === "you" || message.author === "system"
      ? undefined
      : authorOfId(store, message.author)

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
    system: isSystem(spec),
    enabled: isEnabled(spec),
  }))

  const channelDucks: ChannelDuck[] = allDucks.map((spec) => ({
    id: spec.id,
    name: spec.name,
    title: spec.title,
    tint: tintOf(spec.color),
    system: isSystem(spec),
  }))

  /** What a model picker may offer: the providers left on, with the models they leave shown (§3). */
  const pickable =
    catalog === undefined
      ? []
      : pickableProviders(catalog.providers, settings)

  // The sheet offers what the host registered and what the project installed (§3, §7).
  const capabilities = store.header.capabilities
  const registeredTabs = store.header.tabTypes
  const skills = skillsOf(store).map((skill) => skill.name)

  // Every tab the room's own documents name, chat first (§6). A type the plugins
  // draw and the ones this build draws are read the same way: from the document.
  const stripTabs: RoomTab[] = [
    { id: "chat", label: "chat" },
    ...roomTabs.map((item) => ({ id: item.id, label: item.title || item.type })),
  ]
  const activeTab = roomTabs.find((item) => item.id === tab)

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
      if (item.type === "files") {
        status[item.id] = { count: watched.length, dot, ...owner }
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
  }, [store, messages, roomTabs, surfaces, unread, watched.length, readAt])

  const threadRoot = thread === undefined ? undefined : messages.find((item) => item.id === thread)
  const threadReplies: ThreadReply[] = messages
    .filter((item) => item.threadRoot === thread)
    .map((item) => {
      const spec = item.author === "you" ? undefined : findDuck(store, item.author)
      return {
        author:
          item.author === "you" || spec === undefined
            ? undefined
            : { name: spec.name, tint: tintOf(spec.color) },
        text: textOf(item.parts),
        when: clock(item.at),
      }
    })

  // The thread docks in the channel's fourth column, so it only exists while the channel is shown.
  const threadOpen = threadRoot !== undefined && section === "channels" && room !== undefined

  const files = watched.map((path) => ({
    path,
    dir: shortPath(dirOf(path), home),
    when: "watched",
  }))
  const watcher = {
    name:
      findDuck(store, roomTabs.find((item) => item.type === "files")?.duckId)?.name ??
      "file watcher",
  }
  const suggestions: FileSuggestion[] = hits.map((hit) => ({
    path: hit.path,
    ...(hit.line === undefined ? {} : { note: `line ${hit.line}` }),
  }))

  /** The duck editor: a page of its own in the library, a sheet over a channel anywhere else. */
  const duckEditor = (layout: "sheet" | "page") =>
    sheet === undefined ? null : (
      <DuckSheet
        layout={layout}
        draft={sheet.draft}
        capabilities={capabilities}
        skills={skills}
        tabTypes={registeredTabs}
        providers={pickable}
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
        onCancel={() => setSheet(undefined)}
        onExport={() => void exportDuck()}
        onRollback={(version) => void rollbackDuck(version)}
      />
    )

  return (
    <View
      // Narrow, the columns stack: the rail, the section's list, then the page, which grows to
      // fill the screen and scrolls with the window.
      display={{ default: "grid", narrow: "flex" }}
      flexDirection="column"
      gridTemplateColumns={
        threadOpen
          ? `48px 244px minmax(0,1fr) ${THREAD_PANEL_WIDTH}px`
          : "48px 244px minmax(0,1fr)"
      }
      minHeight="100vh"
      backgroundColor={palette.paper}
    >
      <Rail section={section} connection={state} detail={stateDetail} onSection={setSection} />

      <Sidebar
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

      <View
        flexDirection="column"
        minWidth={0}
        flexGrow={1}
        height={{ default: "100vh", narrow: "auto" }}
        overflowY={{ default: "auto", narrow: "visible" }}
        overflowX={{ default: "hidden", narrow: "visible" }}
        paddingTop={PAGE_TOP}
        paddingBottom={0}
        paddingHorizontal={pageGutter}
      >
        {/* One notice for every screen: settings and the library set it too, so it cannot live in
            the room branch alone (§F18). */}
        {notice === undefined ? null : (
          <Text marginTop={10} fontFamily="mono" fontSize={10} lineHeight="14px" color={palette.dangerFg}>
            {notice.message}
          </Text>
        )}

        {section === "library" && sheet !== undefined ? (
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
          <View
            flexDirection={{ default: "row", narrow: "column" }}
            alignItems={{ default: "flex-start", narrow: "stretch" }}
            gap={{ default: 26, narrow: 0 }}
            flexGrow={1}
            flexShrink={0}
            marginTop={-PAGE_TOP}
          >
            {/* Beside the roster it takes the width that is left; stacked under it, it is as tall as
                its log, so the window has the whole page to scroll. */}
            <View
              flexDirection="column"
              flexGrow={1}
              flexShrink={1}
              flexBasis={{ default: 0, narrow: "auto" }}
              minWidth={0}
              minHeight="100%"
            >
              {/* The channel's name and its tabs stay in view while the log scrolls under them;
                  narrow, the window scrolls and the rail's bar is above them. */}
              <View
                position="sticky"
                top={{ default: -PAGE_TOP, narrow: RAIL_BAR_HEIGHT - PAGE_TOP }}
                zIndex={2}
                backgroundColor={palette.paper}
                paddingTop={PAGE_TOP}
              >
              <RoomHeader name={room.name} />

              <TabStrip
                tabs={stripTabs}
                tab={tab}
                onTab={setTab}
                status={tabStatus}
                onClearDot={(tabId) =>
                  setReadAt((current) => ({ ...current, [tabId]: Date.now() }))
                }
              />
              </View>


              {tab === "chat" ? (
                <View flexDirection="column" flexGrow={1} flexShrink={0} width="100%">
                  <View
                    role="log"
                    aria-label="room log"
                    gap={20}
                    paddingTop={22}
                    paddingBottom={8}
                    maxWidth={900}
                    width="100%"
                  >
                    {messages.length === 0 && writing.length === 0 ? (
                      <Text
                        fontSize={12}
                        lineHeight="18px"
                        color={palette.faint}
                        paddingVertical={6}
                      >
                        nothing yet
                      </Text>
                    ) : (
                      <>
                        {messages.map((message) => (
                          <MessageRow
                            key={message.id}
                            message={message}
                            author={authorOf(message)}
                            names={names}
                            replies={
                              messages.filter((item) => item.threadRoot === message.id).length
                            }
                            onReply={() => setThread(message.id)}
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
                                host={{ views, room, ducks: allDucks, pagesOrigin: launch.pagesOrigin, send: pluginSend, subscribe }}
                              />
                            )}
                          />
                        ))}
                        {writing.map((turn) => (
                          <MessageRow
                            key={`live-${turn.turnId}`}
                            message={liveMessageOf(turn)}
                            author={authorOfId(store, turn.duckId)}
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
                                host={{ views, room, ducks: allDucks, pagesOrigin: launch.pagesOrigin, send: pluginSend, subscribe }}
                              />
                            )}
                          />
                        ))}
                      </>
                    )}
                  </View>

                  <Composer
                    status={<ThinkingLine ducks={thinking} />}
                    value={draft}
                    onChange={setDraft}
                    onSend={() => void send()}
                    placeholder={`message #${room.name} — @ to mention a duck, /files name.md to pick a file`}
                    hint="enter sends · shift+enter for a new line"
                    disabled={state !== "live"}
                    ducks={roomDucks.map((duck) => ({
                      id: duck.id,
                      name: duck.spec?.name ?? duck.id,
                      role: duck.spec?.title ?? "duck",
                    }))}
                    files={watched}
                    refs={refs}
                    home={home}
                    onRefsChange={setRefs}
                    onOpenFiles={() => {
                      setDock(true)
                      void search("")
                    }}
                    dock={
                      dock ? (
                        <FileDock
                          roomName={room.name}
                          watched={watched.map((path) => ({
                            path,
                            note: shortPath(dirOf(path), home),
                          }))}
                          results={suggestions.map((hit) => ({
                            path: hit.path,
                            note: hit.note ?? "file",
                          }))}
                          query={query}
                          home={home}
                          picking={picking}
                          onQuery={(value) => void search(value)}
                          onAdd={(path) => void setWatch([...watched, path])}
                          onRemove={(path) =>
                            void setWatch(watched.filter((item) => item !== path))
                          }
                          onPick={() => void pick()}
                          onClose={() => setDock(false)}
                        />
                      ) : undefined
                    }
                  />
                </View>
              ) : activeTab?.type === "files" ? (
                <View
                  role="region"
                  aria-label="files page"
                  maxWidth={880}
                  width="100%"
                  paddingTop={24}
                  paddingBottom={64}
                >
                  <PageHero
                    tab="files"
                    roomName={room.name}
                    title="What this room is allowed to read."
                    deck="The watcher publishes this list and nothing else. Edits are picked up automatically; `/files` in the composer edits the list without leaving the chat."
                    owner={{ name: watcher.name, tint: "wat" }}
                    meta={[
                      { k: "watching", v: `${watched.length} files` },
                      { k: "room", v: `#${room.name}` },
                    ]}
                  />
                  <FilesPane
                    roomName={room.name}
                    files={files}
                    suggestions={suggestions}
                    home={home}
                    picking={picking}
                    onSearch={(value) => void search(value)}
                    onAdd={(path) => void setWatch([...watched, path])}
                    onRemove={(path) => void setWatch(watched.filter((item) => item !== path))}
                    onPick={() => void pick()}
                  />
                </View>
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
                          ducks={allDucks}
                          pagesOrigin={launch.pagesOrigin}
                          send={pluginSend}
                          subscribe={subscribe}
                        />
                      </ViewBoundary>
                    )
                  }

                  // Duck-owned surface tab: show the surface in a frame.
                  const surface = surfaceOfTab(surfaces, activeTab)
                  if (surface !== undefined) {
                    return (
                      <View maxWidth={900} width="100%" paddingTop={22} paddingBottom={64}>
                        <SurfaceFrame
                          surface={surface}
                          versions={[]}
                          onPickVersion={() => {}}
                        />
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
            </View>
            {threadOpen ? null : (
              <ChannelDucks
                members={channelDucks.filter((duck) => room.duckIds.includes(duck.id))}
                available={channelDucks.filter(
                  (duck) => !duck.system && !room.duckIds.includes(duck.id),
                )}
                onAdd={(duckId) => void setInChannel(duckId, true)}
                onRemove={(duckId) => void setInChannel(duckId, false)}
                onOpen={openDuck}
                pageTop={PAGE_TOP}
              />
            )}
          </View>
        )}
      </View>

      <ThreadPanel
        open={threadOpen}
        parent={
          threadRoot === undefined
            ? undefined
            : {
                who:
                  threadRoot.author === "you"
                    ? "you"
                    : (findDuck(store, threadRoot.author)?.name ?? threadRoot.author),
                role:
                  threadRoot.author === "you"
                    ? undefined
                    : findDuck(store, threadRoot.author)?.title,
                when: clock(threadRoot.at),
                excerpt: textOf(threadRoot.parts),
              }
        }
        roomName={room?.name ?? ""}
        replies={threadReplies}
        onReply={(text) => {
          if (room === undefined || thread === undefined) return
          void request("message.post", { roomId: room.id, text, threadRoot: thread })
        }}
        onClose={() => setThread(undefined)}
      />

      {sheet === undefined || section === "library" ? null : duckEditor("sheet")}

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
          tabTypes={registeredTabs}
          providers={pickable}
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
          initialDuckIds={sidebarDucks
            .filter((duck) => !duck.system && duck.enabled)
            .map((duck) => duck.id)}
          onCreate={createRoom}
          onClose={() => setCreating(false)}
        />
      ) : null}

      {/* No core is behind this page: it runs on sample data that lives in memory, so nothing a
          person does here is kept. It is said where it cannot be missed, in the page's own top
          margin, so it moves nothing. */}
      {launch.mock ? (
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
          <Text fontFamily="mono" fontSize={9.5} lineHeight="12px" fontWeight="600" letterSpacing={0.4} color={palette.warnFg}>
            sample data, not the app · nothing here is saved and a refresh resets it · start the app with `bun run dev`
          </Text>
        </View>
      ) : null}

      <DebugDot
        state={launch.mock ? "mock core" : state}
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
          {
            label: "log the store to the console",
            note: "every document the core has sent this window",
            run: () => console.log(store),
          },
        ]}
      />
    </View>
  )
}
