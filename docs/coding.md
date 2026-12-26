# Build, debug and discuss a program

You can work in Files without a watch, a duck or a model key. Linking a folder makes it
available to the chat. Attaching a project picks the files this window will compile.
Sharing a selection is a separate action.

## Try the C++ example

The debugger needs WebAssembly JavaScript Promise Integration (JSPI). In DUCC,
open the information button beside **Reference** and look for **Available with JSPI**.
For a browser session, use a current Chrome build. From the repository root with
Bun 1.4.4, run

```sh
bun install --frozen-lockfile
bun run build:web
bun run dev
```

The first full build fetches the pinned browser assets and verifies their digests.
Development startup reuses locally verified assets. If they are absent, you can still
edit files. After the first full build, use `bun run build:web --offline` to rebuild
from the cache. Running a program needs no network connection. A remote model still
needs a connection to its provider.

1. Open a chat. In **Files**, use **Add workspace** to link
   [the example folder](../plugins/coding/fixtures/cpp) on the machine running Duccs.
2. Open `main.cpp`, choose **Use as project**, check `record.hpp` alongside the entry
   file and choose **Attach project**. The **Problems** panel lists the project files.
3. In `record.hpp`, change `unsigned len` to `unsigned short len`. Leave the tab
   unsaved. Back in `main.cpp`, hover over the second `row.len` on line 8. The type
   reflects the draft. **F12** opens the definition and **Shift+F12** finds references.
4. Choose **Run**. Under **Output**, look for `43` and exit code 0. The build uses a
   snapshot of the checked files, including drafts on inactive tabs. Saving is independent.
5. Click the gutter at line 10 or press **F9** there. Press **F5** to start debugging.
   At the stop, `local` is 42. **Step over** advances to line 11 with `after` equal to 43.
   Use **Memory** next to `bytes` to see `44 55 43 43` and the text `DUCC`.
6. Choose **Stop** to release the debugger. Open the command palette with the keyboard
   button beside the project name. Search for **Build**, **Inspect symbol**, **Heap profiles**
   or **Detach project**. Undo the header edit to keep the example unchanged.

A project belongs to one linked item, chat and window. A loose file cannot import a
sibling from another link. Only checked files enter the browser tools. Choose up to
512 files, 1 MiB each and 16 MiB total. An unreadable, oversized or conflicting input
must be resolved before the next capture. If a dependency changes during a build,
**Earlier input** identifies results from the previous snapshot.

If two windows save from the same base, the second writer sees a conflict. Compare
your draft with the incoming disk version before keeping the draft or using the
disk copy. An external editor can still write independently of Duccs.

## Editor controls

The top right of Files holds the project selector, Debug, Check and Run. While paused,
the same row offers the step controls, Stop and Continue. Hover over a button for its
shortcut. The command palette shares the room’s file and page search. It lists actions
for the current window and explains why an unavailable command is disabled.

| Action | Shortcut |
| --- | --- |
| Open command palette | ⌘K or Ctrl+K, ⌘⇧P or Ctrl+Shift+P, F1 |
| Run | Ctrl+Enter |
| Check | Ctrl+Shift+Enter |
| Run tests | Ctrl+Alt+Enter |
| Start debugging or continue | F5 |
| Cancel a job or stop debugging | Shift+F5 |
| Toggle a breakpoint on the current line | F9 |
| Step over, into or out | F10, F11, Shift+F11 |
| Complete at the cursor | Ctrl+Space |
| Inspect symbol | Ctrl+I |
| Go to definition or find references | F12, Shift+F12 |

Without a breakpoint, Debug stops in `main`. The **Debug** panel also accepts a
function name. A system shortcut can take precedence over the browser. You can
always use the toolbar or the palette.

The bottom bar keeps **Reference**, toolchain information, activity and the latest
build mode visible while you switch panels. Running tests switches the mode to
**Standard** and preserves the previous **Output**. Click the book to search local examples for your
language, or select a symbol before opening it. Click the information button to
check the target, worker support and paused thread. The right side tracks the open
file, indentation and cursor. On a small screen the bar keeps the cursor and moves
details into the information dialog.

## Test a program

In **Tests**, edit the starter case or choose **+ Case**. Enter arguments one per
line. Spaces within a line belong to that argument. A blank field means no arguments
unless you check **Pass one empty argument**. Enter standard input, expected standard
output and error text literally. For the C++ example, type `43` followed by Enter in
**Expected stdout**, leave stderr empty and use exit code 0.

**Run tests** builds the current files once and runs the cases in separate workers.
The table shows whitespace and line breaks explicitly, so `"43"` and `"43\n"` differ.
Use **Run** on a case to retry just that case. Editing a source invalidates earlier
results. Changing a case clears its result.

Cases and their output stay in this window for the attached project. Detaching,
reattaching or reloading clears them. Runs in **Tests** leave the regular **Output**
and memory snapshot alone and do not send test inputs or results to ducks.

## Available tools

| Entry | Browser support | Limits |
| --- | --- | --- |
| C17 or C++20 | clangd, compiler, run and debug | One translation unit plus selected headers. Completion with `<vector>` is disabled because it can crash this clangd build. |
| Rust 2021 | rustc checks, run and debug against `wasm32-wasip1` | One dependency-free source file. Cargo, semantic navigation and expression watches are unavailable. |
| Zig | ZLS navigation, compiler checks, run and experimental debugging | Include imported sources. The first stop can take over 12 seconds. |

The browser runs WASI Preview 1 programs. Project build scripts and native toolchains
are outside this workflow. A run has a 10-second limit, a 256 MiB guest memory limit
and a 1 MiB output limit. If a tool is unavailable, use Files to edit or save normally.
See [tested versions, limitations and verification commands](../plugins/coding/README.md).

## Sharing a selection

Give the intended duck `coding.context` on its settings sheet. Select text in Files,
choose **Ask in chat**, read the preview, choose recipients and select any extra evidence.
**Attach to question** adds a removable label to the draft. Send within 30 seconds.
If the label expires, **Retry with selection** opens a fresh preview and **Send without
context** sends the text and ordinary references alone.

The selected model or driver receives the private excerpt and can use the granted
tools for that turn. Choose a provider you trust with the material. People in the room
see the question, the reply and any published comments. A model can repeat sensitive
information in its answer. Text pasted into the question is public to the room.
Existing workspace, shell and watched-context permissions still matter.

| Duck grant | What it allows during an authorized turn |
| --- | --- |
| `coding.context` | The selected occurrence. The default limit is 4,096 characters. |
| `coding.language` | Hover, definition, references and diagnostics for the captured input. |
| `coding.build` | Diagnostics, output and mapped traps for a shared build or run. |
| `coding.review` | Public review comments and replies anchored to the selected range. |
| `coding.debug` | Frames, variables and their children at a shared stop. |
| `coding.memory` | Up to 256 bytes per read at a shared stop or within the selected completed-run range. |
| `coding.heap` | Ranked stacks for a named metric in a shared report. |

For a duck that only answers questions about selected code, start with this
[duck file](duck-files.md) fragment.

```yaml
capabilities:
  - id: coding.context
    config:
      enabled: true
      maxCharacters: 4096
  - coding.language
```

The private attachment belongs to the sending window. Access lasts at most five
minutes and ends when the turn finishes, the project disconnects or authorization
is lost. Private reads cannot step, run or edit. A blind or disabled duck is ineligible.
Drivers must support disposable sessions. Reopening the chat restores public history
without restoring access to the private selection.

**Automatic suggestions** in Problems is a separate opt-in for a specific duck and
failure type. New errors use the language grant and traps use the build grant. Only
the matching failure is shared. Detaching resets the choice. A watch on a saved file
has separate controls under **Duck access**.

## Comments, memory and heap reports

- **+ Comment** starts a public discussion. The selected text stays in Files. If the
  range becomes ambiguous, select the intended occurrence and use **Reattach** on the
  thread. A resolved thread can be reopened.
- A paused memory read belongs to that stop. After an ordinary run, choose **Inspect
  memory** in Output, enter a decimal or hexadecimal offset and read up to 256 bytes.
  `??` means unreadable. Sharing completed memory includes only the displayed range.
- In **Heap**, profile a fresh run or import a pprof, Massif, DHAT or Memcheck
  [sample report](../plugins/coding/fixtures/reports). Compare like metrics and units.
  Imported reports have independent provenance. Empty samples cannot establish zero
  usage. Private arenas and unsupported allocators can leave gaps in coverage.

## Updating or rolling back

If the running core predates versioned web releases, save your drafts and let any
active turns finish. Quit all clients using that data folder, then start the rebuilt
app once. Reloading a window or opening a second one reconnects to the old core.

After that first restart, a development build picks up `bun run build:web` on reload.
Existing windows can finish loading assets from their original release. Use
`bun run rollback:web` to select the previous verified web build and reload.
See [desktop packaging](../apps/desktop/README.md) for paired core releases and
[plugin authoring](plugin-authoring.md) for activation, registration and retirement.
