import { useCallback, useEffect, useMemo, useState } from "react"
import type { DuckSpec, FileMatch, Message, MessagePart, MemoryEntry } from "@duck/contracts"
import {
  Composer,
  DuckSheet,
  EmptyState,
  FileDock,
  FilesPane,
  Message as MessageRow,
  PageHero,
  Rail,
  RoomHeader,
  Sidebar,
  SystemLine,
  TabStrip,
  Text,
  ThreadPanel,
  View,
  palette,
  pressable,
  type ComposerRef,
  type DuckDraft,
  type FileSuggestion,
  type MessageAuthorView,
  type RailSection,
  type RoomTab,
  type SidebarDuck,
  type SidebarRoom,
  type ThreadReply,
  type Tint,
} from "@duck/ui"

import { readLaunch } from "./connection/launch"
import { useCore } from "./connection/use-core"
import {
  ducks,
  findDuck,
  memoriesOf,
  messagesOfRoom,
  rooms,
  surfacesOfRoom,
  tabsOfRoom,
  unreadOfRoom,
  watchOf,
} from "./state/store"

const TINTS: Tint[] = ["duck", "syn", "dat", "wat", "can", "htm", "tra", "edg", "arc"]

const BLANK: DuckDraft = {
  name: "",
  title: "",
  description: "",
  color: "#2e6a4e",
  instructions: "",
  replyStyle: "",
  memories: "",
  capabilities: [],
  configs: {},
  modelProvider: "",
  modelName: "",
  thinking: "",
  blind: false,
  skills: "",
  caresAbout: "",
  routines: "",
  tabTypes: "",
  tabMax: 1,
  maxTurns: 8,
  duckCallDepth: 1,
  turnTimeoutMs: 60_000,
  budgetUsd: 1,
  reserveTokens: 20_000,
  keepRecentTokens: 40_000,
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
  return parts.filter(isText).map((part) => part.text).join(" ")
}

function clock(at: number): string {
  const date = new Date(at)
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
}

function dirOf(path: string): string {
  const cut = path.lastIndexOf("/")
  return cut === -1 ? "./" : path.slice(0, cut)
}

function lines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
}

function configOf(text: string | undefined): unknown {
  if (text === undefined || text.trim().length === 0) return {}
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

/** A routine's trigger as the one line the sheet shows: `file <pattern>`, or its kind. */
function triggerLine(on: DuckSpec["routines"][number]["on"]): string {
  return "pattern" in on && typeof on.pattern === "string" ? `file ${on.pattern}` : on.kind
}

function draftOf(spec: DuckSpec | undefined, memories: readonly MemoryEntry[]): DuckDraft {
  if (!spec) return { ...BLANK }
  return {
    name: spec.name,
    title: spec.title,
    description: spec.description,
    color: spec.color,
    instructions: spec.instructions,
    replyStyle: spec.replyStyle ?? "",
    memories: memories.map((entry) => entry.text).join("\n"),
    capabilities: spec.capabilities.map((capability) => capability.id),
    configs: Object.fromEntries(
      spec.capabilities.map((capability) => [capability.id, JSON.stringify(capability.config)]),
    ),
    modelProvider: spec.model?.provider ?? "",
    modelName: spec.model?.model ?? "",
    thinking: spec.model?.thinking ?? "",
    blind: spec.blind,
    skills: spec.skills.join("\n"),
    caresAbout: spec.caresAbout.join("\n"),
    routines: spec.routines
      .map((routine) => `${routine.name} | ${routine.instruction} | ${triggerLine(routine.on)}`)
      .join("\n"),
    tabTypes: spec.tabs.types.join(", "),
    tabMax: spec.tabs.max,
    maxTurns: spec.limits.maxTurns,
    duckCallDepth: spec.limits.duckCallDepth,
    turnTimeoutMs: spec.limits.turnTimeoutMs,
    budgetUsd: spec.limits.budgetUsd,
    reserveTokens: spec.limits.compaction.reserveTokens,
    keepRecentTokens: spec.limits.compaction.keepRecentTokens,
  }
}

function specOf(draft: DuckDraft, id: string, previous: DuckSpec | undefined): DuckSpec {
  const model =
    draft.modelProvider.trim() && draft.modelName.trim()
      ? {
          provider: draft.modelProvider.trim(),
          model: draft.modelName.trim(),
          ...(draft.thinking ? { thinking: draft.thinking } : {}),
        }
      : undefined
  return {
    id,
    name: draft.name.trim(),
    title: draft.title.trim(),
    description: draft.description.trim(),
    color: draft.color,
    origin: previous?.origin ?? "custom",
    driver: previous?.driver ?? "model",
    instructions: draft.instructions,
    ...(draft.replyStyle.trim() ? { replyStyle: draft.replyStyle.trim() } : {}),
    ...(model === undefined ? {} : { model }),
    blind: draft.blind,
    skills: lines(draft.skills),
    capabilities: draft.capabilities.map((capability) => ({
      id: capability,
      config: configOf(draft.configs[capability]),
    })),
    caresAbout: lines(draft.caresAbout),
    routines: lines(draft.routines).map((line, index) => {
      const [name, instruction, on] = line.split("|").map((piece) => piece.trim())
      const trigger =
        on?.startsWith("file ") === true
          ? { kind: "file" as const, pattern: on.slice(5).trim() }
          : { kind: "message" as const }
      return {
        id: `routine-${index + 1}`,
        name: name || `routine ${index + 1}`,
        instruction: instruction ?? "",
        on: trigger,
      }
    }),
    tabs: {
      types: draft.tabTypes
        .split(",")
        .map((type) => type.trim())
        .filter(Boolean),
      max: draft.tabMax > 0 ? draft.tabMax : 1,
    },
    limits: {
      maxTurns: draft.maxTurns > 0 ? Math.round(draft.maxTurns) : 8,
      duckCallDepth: Math.max(0, Math.round(draft.duckCallDepth)),
      turnTimeoutMs: draft.turnTimeoutMs > 0 ? Math.round(draft.turnTimeoutMs) : 60_000,
      budgetUsd: Math.max(0, draft.budgetUsd),
      compaction: {
        reserveTokens: Math.max(0, Math.round(draft.reserveTokens)),
        keepRecentTokens: Math.max(0, Math.round(draft.keepRecentTokens)),
      },
    },
  }
}

function slugOf(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
}

/** The web client: one room, its log, its tabs, and the ducks that write them. */
export function App() {
  const launch = useMemo(() => readLaunch(window.location.href), [])
  // Destructured so a dependency list can name one stable callback: the hook's
  // return object is rebuilt every render.
  const { store, state, request, simulateSave } = useCore(launch)

  const [section, setSection] = useState<RailSection>("chats")
  const [roomId, setRoomId] = useState<string | undefined>(undefined)
  const [tab, setTab] = useState<RoomTab>("chat")
  const [draft, setDraft] = useState("")
  const [refs, setRefs] = useState<ComposerRef[]>([])
  const [dock, setDock] = useState(false)
  const [query, setQuery] = useState("")
  const [hits, setHits] = useState<FileMatch[]>([])
  const [thread, setThread] = useState<string | undefined>(undefined)
  const [sheet, setSheet] = useState<
    { editing: boolean; duckId: string; draft: DuckDraft } | undefined
  >(undefined)
  const [notice, setNotice] = useState<string | undefined>(undefined)

  const allRooms = rooms(store)
  const allDucks = ducks(store)
  const room = allRooms.find((item) => item.id === roomId)
  const messages = messagesOfRoom(store, roomId)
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

  const watched = watchOf(store, roomId)?.paths ?? []

  const openRoom = (next: string) => {
    setRoomId(next)
    setSection("chats")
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
        : { refs: refs.map((ref) => ({ kind: ref.kind === "duck" ? "duck" : "file", id: ref.id })) }),
    })
    if (!posted.ok) setNotice(posted.error.message)
  }

  const search = async (text: string) => {
    setQuery(text)
    if (roomId === undefined) return
    const found = await request("files.search", { roomId, query: text })
    if (found.ok) setHits(found.payload.matches)
  }

  const setWatch = async (paths: string[]) => {
    if (roomId === undefined) return
    const saved = await request("watch.set", { roomId, paths })
    if (!saved.ok) {
      setNotice(saved.error.message)
      return
    }
    setDock(true)

  }

  const createRoom = async (name: string) => {
    setNotice(undefined)
    const made = await request("room.create", { name })
    if (!made.ok) {
      setNotice(made.error.message)
      return
    }
    openRoom(made.payload.id)
  }

  const toggleDuck = async (duckId: string) => {
    if (room === undefined) return
    const inRoom = room.duckIds.includes(duckId)
    const saved = await request(inRoom ? "room.roster.remove" : "room.roster.add", {
      roomId: room.id,
      duckId,
    })
    if (!saved.ok) setNotice(saved.error.message)
  }

  const openDuck = (duckId: string) => {
    const spec = findDuck(store, duckId)
    setSheet({ editing: true, duckId, draft: draftOf(spec, memoriesOf(store, duckId)) })
  }

  const createDuck = () => setSheet({ editing: false, duckId: "", draft: { ...BLANK } })

  const saveDuck = useCallback(async () => {
    if (sheet === undefined) return
    const id = sheet.duckId || slugOf(sheet.draft.name)
    if (id.length === 0 || sheet.draft.name.trim().length === 0) return
    const previous = findDuck(store, id)
    const saved = await request("duck.save", {
      duckId: id,
      spec: specOf(sheet.draft, id, previous),
    })
    if (!saved.ok) {
      setNotice(saved.error.message)
      return
    }
    // A duck's memories live in their own document, and no command writes it yet.
    if (sheet.draft.memories !== draftOf(previous, memoriesOf(store, id)).memories) {
      setNotice("the wire has no command for a duck's memory yet; the spec saved without it")
    }
    setSheet(undefined)
  }, [request, sheet, store])

  const authorOf = (message: Message): MessageAuthorView | undefined => {
    if (message.author === "you" || message.author === "system") return undefined
    const spec = findDuck(store, message.author)
    return {
      name: spec?.name ?? message.author,
      tint: spec ? tintOf(spec.color) : "duck",
      ...(spec?.title ? { role: spec.title } : {}),
      blind: spec?.blind === true,
    }
  }

  const lastText = (message: Message | undefined): string => {
    if (message === undefined) return "nothing yet"
    const text = textOf(message.parts).trim()
    if (text.length > 0) return text
    const block = message.parts.find((part) => "data" in part)
    return block === undefined ? "—" : block.type.replace(/^data-/, "")
  }

  const sidebarRooms: SidebarRoom[] = allRooms.map((item) => {
    const roomMessages = messagesOfRoom(store, item.id)
    return {
      id: item.id,
      name: item.name,
      preview: lastText(roomMessages.filter((message) => message.author !== "system").at(-1)),
      count: roomMessages.length,
      unread: unreadOfRoom(store, item.id).size > 0,
    }
  })

  const sidebarDucks: SidebarDuck[] = allDucks.map((spec) => ({
    id: spec.id,
    name: spec.name,
    title: spec.title,
    tint: tintOf(spec.color),
    origin: spec.origin,
    inRoom: room?.duckIds.includes(spec.id) === true,
  }))

  const tabStatus = useMemo(() => {
    const match = (type: string) => (candidate: string) =>
      type === "canvas" ? candidate.startsWith("canvas") : candidate === type
    const surfaceOf = (type: string) => {
      const tabDoc = roomTabs.find((item) => match(type)(item.type))
      if (tabDoc === undefined) return undefined
      return surfaces.find(
        (surface) => surface.placement === "tab" && surface.ownerDuckId === tabDoc.duckId,
      )
    }
    const dotOf = (type: string) => {
      const tabDoc = roomTabs.find((item) => match(type)(item.type))
      return tabDoc !== undefined && unread.has(tabDoc.id)
    }
    const ownerOf = (type: string) => {
      const tabDoc = roomTabs.find((item) => match(type)(item.type))
      const spec = findDuck(store, tabDoc?.duckId)
      if (spec === undefined) return undefined
      return { name: spec.name, tint: tintOf(spec.color), about: spec.title }
    }
    return {
      chat: { count: messages.length, dot: false },
      canvas: {
        version: surfaceOf("canvas")?.version,
        dot: dotOf("canvas"),
        owner: ownerOf("canvas"),
      },
      files: { count: watched.length, dot: dotOf("files"), owner: ownerOf("files") },
      explain: {
        version: surfaceOf("markdown")?.version,
        dot: dotOf("markdown"),
        owner: ownerOf("markdown"),
      },
      page: { version: surfaceOf("html")?.version, dot: dotOf("html"), owner: ownerOf("html") },
    }
  }, [store, messages.length, roomTabs, surfaces, unread, watched.length])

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

  const files = watched.map((path) => ({ path, dir: dirOf(path), when: "watched" }))
  const watcher = {
    name: findDuck(store, roomTabs.find((item) => item.type === "files")?.duckId)?.name ?? "file watcher",
  }
  const suggestions: FileSuggestion[] = hits.map((hit) => ({
    path: hit.path,
    ...(hit.line === undefined ? {} : { note: `line ${hit.line}` }),
  }))

  return (
    <View
      display="grid"
      gridTemplateColumns="48px 244px minmax(0,1fr)"
      minHeight="100vh"
      backgroundColor={palette.paper}
    >
      <Rail section={section} connection={state} onSection={setSection} />

      <Sidebar
        section={section}
        rooms={sidebarRooms}
        ducks={sidebarDucks}
        activeRoomId={roomId}
        onOpenRoom={openRoom}
        onCreateRoom={createRoom}
        onOpenDuck={openDuck}
        onCreateDuck={createDuck}
        onToggleDuck={toggleDuck}
      />

      <View
        flexDirection="column"
        minWidth={0}
        height="100vh"
        overflow="auto"
        paddingTop={22}
        paddingBottom={0}
        paddingHorizontal={30}
      >
        {room === undefined ? (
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
          <>
            <View flexDirection="row" alignItems="flex-start" justifyContent="space-between" gap={18} maxWidth={940} width="100%">
              <RoomHeader name={room.name} project={store.project?.name} />
              {simulateSave === undefined ? null : (
              <View
                {...pressable(() => simulateSave?.(room.id), "simulate a file save")}
                borderWidth={1}
                borderColor={palette.line2}
                borderRadius={6}
                backgroundColor={palette.card}
                paddingVertical={5}
                paddingHorizontal={7}
              >
                  <Text fontFamily="mono" fontSize={8.5} lineHeight="8.5px" fontWeight="600" letterSpacing="0.77px" textTransform="uppercase" color={palette.faint}>
                    simulate a save
                  </Text>
                </View>
              )}
            </View>

            <TabStrip tab={tab} onTab={setTab} status={tabStatus} />

            {notice === undefined ? null : (
              <Text marginTop={10} fontFamily="mono" fontSize={10} lineHeight="14px" color="#8d3f33">
                {notice}
              </Text>
            )}

            {tab === "chat" ? (
              <View flexDirection="column" flex={1} minHeight={0} width="100%">
                <View role="log" aria-label="room log" gap={20} paddingTop={22} paddingBottom={8} maxWidth={900} width="100%">
                  {messages.length === 0 ? (
                    <Text fontSize={12} lineHeight="18px" color={palette.faint} paddingVertical={6}>
                      nothing yet
                    </Text>
                  ) : (
                    messages.map((message) =>
                      message.author === "system" ? (
                        <SystemLine key={message.id} text={textOf(message.parts)} />
                      ) : (
                        <MessageRow
                          key={message.id}
                          message={message}
                          author={authorOf(message)}
                          names={names}
                          replies={messages.filter((item) => item.threadRoot === message.id).length}
                          onReply={() => setThread(message.id)}
                        />
                      ),
                    )
                  )}
                </View>

                <Composer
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
                  onRefsChange={setRefs}
                  onOpenFiles={() => {
                    setDock(true)
                    void search("")
                  }}
                  dock={
                    dock ? (
                      <FileDock
                        roomName={room.name}
                        watched={watched.map((path) => ({ path, note: dirOf(path) }))}
                        results={suggestions.map((hit) => ({
                          path: hit.path,
                          note: hit.note ?? "file",
                        }))}
                        query={query}
                        onQuery={(value) => void search(value)}
                        onAdd={(path) => void setWatch([...watched, path])}
                        onRemove={(path) => void setWatch(watched.filter((item) => item !== path))}
                        onClose={() => setDock(false)}
                      />
                    ) : undefined
                  }
                />
              </View>
            ) : tab === "files" ? (
              <View role="region" aria-label="files page" maxWidth={880} width="100%" paddingTop={24} paddingBottom={64}>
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
                  onSearch={(value) => void search(value)}
                  onAdd={(path) => void setWatch([...watched, path])}
                  onRemove={(path) => void setWatch(watched.filter((item) => item !== path))}
                />
              </View>
            ) : (
              <View maxWidth={900} width="100%" paddingTop={22} paddingBottom={64} gap={10}>
                <PageHero
                  tab={tab}
                  roomName={room.name}
                  title={
                    surfaces.find(
                      (surface) =>
                        surface.placement === "tab" &&
                        surface.ownerDuckId ===
                          roomTabs.find((item) =>
                            tab === "canvas" ? item.type.startsWith("canvas") : item.type === TAB_TYPE[tab],
                          )?.duckId,
                    )?.title ?? `no ${tab} surface yet`
                  }
                  deck="The surface is committed by the duck that owns this tab. Its renderer arrives with stage 4; the document is already the source of truth."
                  owner={{
                    name:
                      findDuck(
                        store,
                        roomTabs.find((item) =>
                          tab === "canvas" ? item.type.startsWith("canvas") : item.type === TAB_TYPE[tab],
                        )?.duckId,
                      )?.name ?? "duck",
                    tint: "duck",
                  }}
                  meta={[{ k: "room", v: `#${room.name}` }]}
                />
              </View>
            )}
          </>
        )}
      </View>

      <ThreadPanel
        open={threadRoot !== undefined}
        parent={
          threadRoot === undefined
            ? undefined
            : {
                who: threadRoot.author === "you" ? "you" : (findDuck(store, threadRoot.author)?.name ?? threadRoot.author),
                role: threadRoot.author === "you" ? undefined : findDuck(store, threadRoot.author)?.title,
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

      <DuckSheet
        open={sheet !== undefined}
        editing={sheet?.editing === true}
        draft={sheet?.draft ?? BLANK}
        onChange={(patch) =>
          setSheet((current) =>
            current === undefined ? current : { ...current, draft: { ...current.draft, ...patch } },
          )
        }
        onSave={() => void saveDuck()}
        onCancel={() => setSheet(undefined)}
      />
    </View>
  )
}

const TAB_TYPE: Record<Exclude<RoomTab, "chat" | "files">, string> = {
  canvas: "canvas",
  explain: "markdown",
  page: "html",
}
