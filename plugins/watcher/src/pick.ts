import { homedir } from "node:os"

import { type CoreServices, type HookHandler, PICK_DEADLINE_MS, requireLocalPaths } from "@duck/contracts"
import { isInternal, normalizeWatchPath } from "@duck/contracts/watch-paths"

/**
 * The `files.pick` hook (§2, §7): the app asks the machine for its own file
 * dialog and the watcher runs it, so the page never needs a command of its own
 * and the same code opens the dialog whether the person is in the Tauri window
 * or a browser tab.
 *
 * A dialog waits for a person, so the bus lets this hook run past its deadline
 * (§2) and the core refuses a second `files.pick` while one is open: two
 * modals fighting for the front of the screen answer nothing.
 */

/** What one dialog program said: its exit code and both streams, exactly as it left them. */
export type DialogResult = { code: number; stdout: string; stderr: string }

/**
 * Runs a dialog program from an argument array — never a shell string (§7). `signal` is
 * aborted when the panel outruns `PICK_DEADLINE_MS`, and a spawner that watches it kills
 * the program instead of leaving it on screen forever.
 */
export type DialogSpawner = (
  program: string,
  args: readonly string[],
  signal: AbortSignal,
) => Promise<DialogResult>

/** One dialog program and the arguments that make it a multi-file picker. */
export type Dialog = { program: string; args: string[] }

/** The options a test or a composition root may fix; every one has a real default. */
export type PickOptions = {
  spawner?: DialogSpawner
  /** The platform whose dialog to open; `process.platform` by default. */
  platform?: NodeJS.Platform
  /** Finds a dialog program by name; `Bun.which` by default, and never called on macOS. */
  which?: (program: string) => string | null
  /** How long the panel may stay up, in ms; `PICK_DEADLINE_MS` by default (§7). */
  deadlineMs?: number
}

/** The line the client shows when the machine has no dialog to open (§7). */
export const NO_DIALOG = "no file dialog on this system; type the full path"

/**
 * The one program that opens a multi-file picker on a platform, or nothing when
 * that platform has none — the client then says `NO_DIALOG` instead of
 * pretending a dialog appeared.
 */
export function dialogFor(
  platform: NodeJS.Platform,
  home: string,
  which: (program: string) => string | null = (program) => Bun.which(program),
): Dialog | undefined {
  if (platform === "darwin") {
    return { program: "osascript", args: ["-l", "JavaScript", "-e", MAC_DIALOG(home)] }
  }
  if (platform === "linux") {
    const zenity = which("zenity")
    if (zenity !== null) {
      return {
        program: zenity,
        args: ["--file-selection", "--multiple", "--separator=\n", "--title=Add files to watch"],
      }
    }
    const kdialog = which("kdialog")
    if (kdialog !== null) {
      // kdialog picks files or one folder, never both in one dialog (§7).
      return {
        program: kdialog,
        args: ["--getopenfilename", home, "--multiple", "--separate-output"],
      }
    }
    return undefined
  }
  if (platform === "win32") {
    return { program: "powershell", args: ["-NoProfile", "-STA", "-Command", WINDOWS_DIALOG] }
  }
  return undefined
}

/**
 * `NSOpenPanel` through the Cocoa bridge: one modal that takes files and folders
 * together, several at a time, opened in the home folder and brought to the
 * front so it is not left behind the window that asked for it (§7).
 *
 * The paths go to stdout and nothing else does: `console.log` in osascript writes
 * to stderr, which is where the hook reads a failure from, so a pick logged that
 * way would reach the hook as an empty answer — a cancel.
 */
function MAC_DIALOG(home: string): string {
  // A bare `osascript` process has no bundle, so macOS leaves its panel behind
  // the window that asked for it. The accessory policy plus an explicit
  // activation is what makes the panel come up in front (§7).
  return `ObjC.import("Cocoa")
const app = $.NSApplication.sharedApplication
app.setActivationPolicy($.NSApplicationActivationPolicyAccessory)
app.activateIgnoringOtherApps(true)
const panel = $.NSOpenPanel.openPanel
panel.setCanChooseFiles(true)
panel.setCanChooseDirectories(true)
panel.setAllowsMultipleSelection(true)
panel.setDirectoryURL($.NSURL.fileURLWithPath(${JSON.stringify(home)}))
const response = panel.runModal
// The response is a bridged NSInteger: only the bridged constant equals it.
if (response === $.NSModalResponseOK) {
  const urls = panel.URLs
  const lines = []
  for (let index = 0; index < urls.count; index += 1) {
    lines.push(ObjC.unwrap(urls.objectAtIndex(index).path))
  }
  const text = $.NSString.alloc.initWithUTF8String(lines.join("\\n") + "\\n")
  const bytes = text.dataUsingEncoding($.NSUTF8StringEncoding)
  $.NSFileHandle.fileHandleWithStandardOutput.writeData(bytes)
}`
}

/** `OpenFileDialog` from the .NET forms assembly: several files, one answer each line (§7). */
const WINDOWS_DIALOG = `Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Multiselect = $true
if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { $dialog.FileNames }`

/** One dialog program run to its exit, both streams read and the code kept (§7). */
const spawnDialog: DialogSpawner = async (program, args, signal) => {
  const child = Bun.spawn([program, ...args], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    signal,
  })
  const [stdout, stderr] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ])
  return { code: await child.exited, stdout, stderr }
}

/** The answer of a panel that outran its deadline: nobody chose anything (§7). */
const TIMED_OUT_DIALOG = Symbol("dialog timed out")

/**
 * One spawner run, bounded (§7): when the panel is still up at the deadline the signal is
 * aborted — which kills the program the default spawner launched — and the hook answers a
 * cancel, so an unanswered modal never holds the command open.
 */
async function opened(
  spawner: DialogSpawner,
  dialog: Dialog,
  deadlineMs: number,
): Promise<DialogResult | typeof TIMED_OUT_DIALOG> {
  const kill = new AbortController()
  const timer = setTimeout(() => kill.abort(), deadlineMs)
  const ran = spawner(dialog.program, dialog.args, kill.signal)
  // A panel abandoned at the deadline may still settle later; its answer is nobody's.
  ran.catch(() => undefined)
  try {
    return await Promise.race([
      ran,
      new Promise<typeof TIMED_OUT_DIALOG>((resolve) => {
        kill.signal.addEventListener("abort", () => resolve(TIMED_OUT_DIALOG), { once: true })
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

/** What this hook reads from the core: the data folder, which no pick may name (§12). */
export type PickServices = Pick<CoreServices, "paths">

/** The hook as the plugin registers it, with its own name and handler kept exact (§2). */
export type PickHook = { hook: "files.pick"; handler: HookHandler<"files.pick"> }

/** The `files.pick` hook: one dialog at a time, and what the person chose as absolute paths (§2, §7). */
export function filesPickHook(services: PickServices, options: PickOptions = {}): PickHook {
  const { dataDir } = requireLocalPaths(services)
  const spawner = options.spawner ?? spawnDialog
  const platform = options.platform ?? process.platform
  const deadlineMs = options.deadlineMs ?? PICK_DEADLINE_MS
  let open = false

  return {
    hook: "files.pick",
    async handler() {
      if (open) return { error: "a file dialog is already open" }
      const dialog = dialogFor(platform, homedir(), options.which)
      if (dialog === undefined) return { error: NO_DIALOG }
      open = true
      try {
        let said: DialogResult | typeof TIMED_OUT_DIALOG
        try {
          said = await opened(spawner, dialog, deadlineMs)
        } catch (error) {
          return { error: missingProgram(error) ? NO_DIALOG : failed(error) }
        }
        if (said === TIMED_OUT_DIALOG) return { paths: [] }
        // A dialog the person dismissed exits non-zero and says nothing (§7).
        if (said.code !== 0) {
          const complaint = said.stderr.trim()
          return complaint === ""
            ? { paths: [] }
            : { error: `the file dialog failed: ${firstLine(complaint)}` }
        }
        return { paths: picked(said.stdout, dataDir) }
      } finally {
        open = false
      }
    },
  }
}

/** The paths a dialog printed, each one the app can watch, with repeats and the data folder dropped (§7, §12). */
function picked(stdout: string, dataDir: string): string[] {
  const found: string[] = []
  for (const line of stdout.split("\n")) {
    const path = normalizeWatchPath(line)
    if (path === undefined || isInternal(dataDir, path) || found.includes(path)) continue
    found.push(path)
  }
  return found
}

/** Whether the spawn failed because the program is not installed, which reads as no dialog at all (§7). */
function missingProgram(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) return false
  return error.code === "ENOENT"
}

function failed(error: unknown): string {
  return `the file dialog failed: ${firstLine(error instanceof Error ? error.message : String(error))}`
}

function firstLine(text: string): string {
  return text.split("\n")[0]?.trim() ?? ""
}
