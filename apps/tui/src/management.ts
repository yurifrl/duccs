import { roomKindOf, type CommandPayloads, type Room, type RoomKind, type WorkspaceCommand } from "@duck/contracts"
import type { Panel } from "./panel"
import type { Client } from "./request"
import { newRoom } from "./controls"
import { ducksPanel } from "./ducks"
import { marketPanel } from "./market"
import { pagesPanel } from "./pages"
import { providersPanel } from "./providers"
import { roomPanel } from "./rooms"
import { settingsPanel } from "./settings"
import type { Shortcuts } from "./shortcuts"
import { activityPanel } from "./threads"

interface Host {
  keys: Shortcuts
  preferences?(): void
  unavailable(operation: keyof CommandPayloads): string | undefined
  show(title: string, panel: Panel): Promise<void>
  refreshRoom(room?: Room): Promise<void>
  refreshDucks(): Promise<void>
}

/** What the room panel offers, named for the kind of room it opens on. */
const manageRoom: Record<RoomKind, Pick<WorkspaceCommand, "title" | "detail">> = {
  channel: { title: "Invite ducks", detail: "Manage room settings, members, history and deletion" },
  direct: { title: "Manage direct message", detail: "Mark read, clear history or delete" },
}

/** Factories stay lazy. Searching the command palette never loads a panel or starts a request. */
export function managementCommands(client: Client, room: Room | undefined, host: Host): WorkspaceCommand[] {
  const needRoom = room ? undefined : "Create a room first"
  const { show, refreshRoom, refreshDucks, unavailable, preferences } = host
  const { shortcut, newRoomShortcut, inviteShortcut } = host.keys
  return [
    { shortcut: newRoomShortcut, title: "New room", detail: "Choose ducks and start a chat",
      run: () => show("New room", newRoom(client, refreshRoom)) },
    { shortcut: inviteShortcut, ...manageRoom[roomKindOf(room)],
      disabled: needRoom ?? unavailable("room.roster.add"),
      run: () => room && show("Manage room", roomPanel(client, room, refreshRoom)) },
    { shortcut: shortcut("d"), title: "Duck workshop", detail: "Edit ducks, grants, memory, versions and routines",
      disabled: unavailable("duck.get"), run: () => show("Ducks", ducksPanel(client, refreshDucks, refreshRoom, room?.id)) },
    { shortcut: shortcut("a"), title: "Activity", detail: "Duck reactions, tokens and cost",
      disabled: needRoom ?? unavailable("reactions.list"),
      run: () => room && show("Activity", activityPanel(client, room.id)) },
    { shortcut: shortcut("b"), title: "Manage pages", detail: "Rename, pin, comment and run page actions",
      disabled: needRoom ?? unavailable("page.update"),
      run: () => room && show("Manage pages", pagesPanel(client, room.id, refreshRoom)) },
    { shortcut: shortcut("4"), title: "Settings", detail: "Model and capability defaults",
      run: () => show("Settings", settingsPanel(client, preferences)) },
    ...(preferences ? [{ shortcut: shortcut(","), title: "TUI preferences",
      detail: "Local terminal settings and leader key", run: preferences }] : []),
    { shortcut: shortcut("v"), title: "Providers", detail: "Models, diagnostics, restart and registry packages",
      disabled: unavailable("providers.list"), run: () => show("Providers", providersPanel(client, unavailable)) },
    { shortcut: shortcut("m"), title: "Marketplace", detail: "Inspect, install, update, remove and create skills",
      disabled: unavailable("market.list"), run: () => show("Marketplace", marketPanel(client, unavailable)) },
  ]
}
