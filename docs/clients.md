# The command line, the terminal chat and MCP

One core serves the web app, the desktop app, the command line, the terminal chat and an MCP
server. They share one data folder, so a message posted from a terminal shows in the window
you have open.

Installed with [`install.sh`](install.md#command-line), the program is `ducc`: `ducc --help`,
`ducc tui`, `ducc mcp`, `ducc web`, and `ducc --version` to see which build it is. From a checkout, after `bun install`, the same commands are
`bun run cli`, `bun run tui` and `bun run mcp`; the examples below use those. They work with the
app closed.

```sh
bun run cli                       # quick start
bun run cli --help                # available commands
bun run cli room create "Review"
bun run cli room list --format json
```

For other inputs, check the operation's schema with `--help`. The CLI accepts JSON
as an argument or on stdin. Replace ROOM with a room ID.

```sh
bun run cli message post --help
bun run cli message post ROOM "Hello"
bun run cli room create --json '{"name":"Empty room","duckIds":[]}'
printf '%s' '{"roomId":"ROOM","text":"Hello"}' | bun run cli message post --json -
```

`--format json` writes one `{ok:true,payload}` or `{ok:false,error:{code,message}}` result
to stdout. Exit codes are 0 for success, 1 for failure, 2 for usage and 3 for a refused
operation. Help includes loaded plugins when connected and shows bundled commands offline.

A standalone CLI command opens the local core in its own process and closes it after the
call. The TUI, MCP, web and desktop launchers start a shared core on demand. Clients using
the same data folder attach automatically over a private local socket. Only a web or
desktop launcher starts the browser server. The core stops after the last launcher or
client exits and outstanding work finishes. A desktop update ends it at once, so terminal
chats and MCP sessions have to be started again. Keep `duck.lock` private. It holds
the local connection key. If an older app already owns the folder, restart it once.

For production, set `DUCC_URL` to the server origin and supply `DUCC_TOKEN` separately in
the client environment. Use HTTPS beyond loopback. The CLI also accepts a private local
launch URL in `DUCC_URL`, `--local` to ignore the override or `--connect` to require a
running session.

A direct message is a chat with one duck. Open it by the duck's ID; the first time makes it, and
later calls answer with the same room. Its ID works wherever a command takes a room, but its
duck and channel settings cannot be changed.

```sh
bun run cli room direct open DUCK
```

## Editing keys in text boxes

Every text box in the web app, the desktop app and the terminal chat takes the shell's editing keys:

| Key | Does |
| --- | --- |
| Ctrl+A, Ctrl+E | Start, end of the line |
| Ctrl+B, Ctrl+F | Back, forward one character |
| Alt+B, Alt+F | Back, forward one word |
| Ctrl+U, Ctrl+K | Delete to the start, end of the line |
| Ctrl+D | Delete the next character |

While you are typing these win over app and browser shortcuts, so Ctrl+K opens the command palette
only outside a text box (Ctrl+Shift+P and F1 open it anywhere). Number fields keep the browser's
keys, and content inside a sandboxed page is not covered. In the terminal chat, the leader chord
(Ctrl+D by default) is taken first; choose another leader to delete with Ctrl+D.

The list is `EDITING_KEYS` in `packages/contracts/src/editing.ts`.

## Terminal chat

Run `bun run tui` or `ducc tui` in an interactive terminal. The terminal starts the local
core automatically or connects to it over its private socket. The web API can stay off.
Unset `DUCC_URL` first.
Posts and saved changes take effect in the same app you use in the browser.

A reply requires a duck in the room and a working model provider. In the new room screen,
select ducks with `Enter` before choosing **Name and create room**. In an existing room,
press `Ctrl+D` then `I` and choose **+ Invite** beside a duck’s name. Inviting a duck
leaves previous messages alone. With an empty message box, press `Ctrl+D` then `U`
to restore the last room question that reached no ducks. Review it and press `Enter` to send.
If the terminal asks you to restart DUCCS, finish active turns and close the older launchers
sharing the same data folder. Running `bun run tui` again starts the updated core.
The line above the input shows queued or thinking ducks.
If nobody received a question or a turn ended without an answer, check the note under it.

The default **leader** is `Ctrl+D`. Press it, release it, then press a second key.
If you choose another leader, use it wherever these instructions say `Ctrl+D`.
Use `N` for a new room, `P` for the command palette, `R` to refresh or `H` for keyboard
help. `[` and `]` switch to the previous and next rooms, keeping each draft. `1` through
`4` open the views below.

`F1` opens the palette directly. Type to filter, use `↑` and `↓` to move and press `Enter`
to choose. `Esc` cancels the leader or closes the palette. In the message box, digits and
`:` type normally. Press `Esc` to navigate. In navigation, `1` through `4` switch views and
`:` opens the palette without the leader. `i` returns to writing. `Ctrl+C` quits.

| View | Controls |
| --- | --- |
| **1 Chat** | `@` mentions a duck. `/files` offers files to attach or opens Files. Use arrows and `Enter` to pick, `Esc` to dismiss and `Ctrl+u` to drop the last reference. `Enter` sends a public message and can wake ducks. `Ctrl+j` adds a line. |
| **2 Files** | Enter a full path to link a folder or file, or choose a saved workspace. `Enter` opens a folder or previews text. `Space` toggles a watch and `m` mutes or restores a watched file’s change cards. **Manage** changes the shared label, sets duck access for this chat or removes the link. |
| **3 Pages** | `Enter` opens the selected page or the published version referenced in a message. `[` and `]` browse versions. `e` folds or expands content, `v` toggles a diff and `Esc` goes back. |
| **4 Settings** | Choose the default model and edit public capability defaults for new grants. Use `Enter` to edit, `←` and `→` to cycle choices, `x` to reset a capability, `s` to save and `r` to discard edits and reload. |

### Local TUI preferences

Open **Settings → TUI preferences**, press the leader then `,`, or search for **TUI preferences**
with `F1`. Use `Enter` or the arrow keys to change an option. Press `s` to save and apply it
immediately. `x` resets the draft to defaults. `r` reloads the file and discards unsaved edits.

The terminal saves preferences under `tui` in `~/.config/Ducc/config.yaml`. The variables that
move the [config folder](duck-files.md#local-folders) move this file too.
The panel shows the path in use. Shared model settings, credentials and drafts
stay separate. If the `tui` section is absent, the terminal reads any previous `tui.json`
preferences. Saving writes YAML and leaves the old file untouched.

```yaml
tui:
  leader: Ctrl+D
  showRooms: true
  showContext: true
  composerLines: 2
```

You can edit the file by hand. Omitted fields use the defaults above. The leader can be
`Ctrl+D`, `Ctrl+G` or `Ctrl+X`. The message box accepts 1–6 lines. Narrow terminals hide side panels
and short terminals reduce the input height automatically. If a file is invalid, correct it
and press `r` in preferences. The terminal keeps the last valid settings and leaves the file alone.

### More terminal commands

The leader also opens these panels. Press the leader before each letter.

| Key | Panel | What you can do |
| --- | --- | --- |
| `I` | Manage room | Invite a duck, remove a member, mark the room read, clear history or delete the room. Edit the description, parallel turns and channel agent, then press `s` to save settings. In a direct message, only mark it read, clear it or delete it. |
| `D` | Duck workshop | Open a saved duck and choose **Message this duck** for its direct message. Create and edit ducks, grant or revoke capabilities, edit their public options, manage memory, inspect prompts and versions, run routines or replay a change. |
| `T` | Threads | Search loaded messages, load earlier history or reply in a thread. |
| `A` | Activity | Review duck reactions, token counts and costs in this room. |
| `L` | Library | Browse, preview and link library items. |
| `M` | Marketplace | Inspect a catalog entry, review its permissions and revision, then install, update or remove it. Browse installed skills or create a local skill. |
| `V` | Providers | Inspect models, scan locally, restart one provider and manage packages from its registry. |
| `E` | Export | Choose a message or published page in this room. Select a registered destination and type `SAVE`. Markdown notes require `saveFolders.markdown` in the host settings. |
| `B` | Manage pages | Manage pages and explicitly submit comments or actions on a published version. |

Package changes, grant changes and provider restarts ask for confirmation. A restart can interrupt
active turns. Private grant values stay on the host. If a catalog revision changes during review,
inspect the new revision before trying again.

Removing a member stops its current turn and revokes access in this room. Clearing
history resets conversations. These actions and deleting a room require typing the
confirmation word shown. Deleting a room keeps files.

While writing, chat checks for replies automatically. In navigation, use `j` and `k` or
the arrows to move, `n` for older messages, `r` to refresh and `?` for reader shortcuts.

Linking starts with no watches or duck access. Removing a link leaves files on disk.
The terminal has no file editor, debugger or provider key controls. Bundled views describe
images, diagrams and videos. Viewing a message or page never runs HTML or triggers actions.
See [plugin authoring](plugin-authoring.md#terminal-alternatives) for fallback views.

## Inbound MCP over stdio

Run `bun run mcp` or configure the MCP host to launch this command from any directory.

```sh
bun /absolute/path/to/duccs/scripts/ducc.ts mcp
```

Local MCP uses the same automatic startup and offers what the command line offers, writes
included: an agent can create a channel, post a message, connect a folder of this machine,
read, change or delete the files in it, and change what a duck may do, running commands
included. It receives no document stream. Settings, provider keys and library files stay off it,
and so do `skill list` and the few operations whose input is a choice between shapes
(`workspace change`, `duck import`, `market inspect`, `market install`). Give access only to
hosts you would trust with a shell.
Ducks can still use outbound MCP connections.

For an explicit WebSocket connection, set a separate random `DUCC_MCP_TOKEN` before
starting the core and give the MCP host `DUCC_URL=http://127.0.0.1:PORT/?token=MCP_TOKEN`
with that port and URL-encoded secret. That token opens only what MCP offers, which includes
everything above. Keep the operator launch URL out of the MCP host.

## Add an operation once

Built-ins declare their schemas and exposure in `packages/contracts/src/operation.ts`.
Register the matching handler in the owning module under `packages/core/src/operations`.
Plugins can declare a new operation and its handler together during registration.

```ts
import type { CoreServices } from "@duck/contracts"
import { z } from "zod"

export default function notes({ commands }: CoreServices) {
  commands.define("notes.count", {
    description: "Count the words in a note",
    input: z.object({ text: z.string() }),
    output: z.object({ words: z.number().int() }),
    effect: "read",
    expose: ["cli", "mcp", "web"],
  }, ({ text }) => ({ words: text.match(/\S+/g)?.length ?? 0 }))
  return {}
}
```

This creates `ducc notes count` in the CLI and `ducc_notes_count` in MCP.
Web clients can invoke `notes.count` through `@duck/client`. Unloading the plugin
removes the operation from live discovery. Registration requires a unique dotted ID,
JSON-compatible schemas and an object input for MCP. Responses are limited to 16 MiB of JSON.

Run `bun run operations:manifest` for the bundled input schemas and client matrix.
`bun run check:operations` checks registration, permissions, package boundaries and
direct, web, CLI and MCP behavior with temporary data.
