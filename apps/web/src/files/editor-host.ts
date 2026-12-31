import { startCompletion } from "@codemirror/autocomplete"
import type { EditorView } from "@codemirror/view"
import {
  type ChannelWorkspace, type EditorAccess, type EditorBuffer, type EditorSelection,
  libraryFileId, type PluginView, workspaceForPath,
} from "@duck/contracts"

import { changed, contents, librarySnapshot } from "./file-buffers"
import type { Files } from "./use-files"

interface EditorOptions {
  files: Pick<Files, "tabs" | "current" | "open">
  linked: readonly ChannelWorkspace[]
  send: PluginView["send"]
  showFiles(): void
}

type Location = Pick<EditorSelection, "from" | "to">

function validRange({ from, to }: Location, length: number) {
  return Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= 0 && to >= from && to <= length
}

/** Stable across renders and dock moves. The active view is always the one mounted by Files. */
export function editorHost(roomId: string, initial: EditorOptions) {
  let options = initial
  let mounted: { path: string; view: EditorView } | undefined
  let pending: { path: string; range: Location } | undefined
  let opening = 0
  const listeners = new Set<() => void>()
  const notify = () => { for (const fn of listeners) fn() }

  function buffer(path: string): EditorBuffer | undefined {
    const file = options.files.tabs.find((tab) => tab.path === path)
    if (!file?.fileId || !workspaceForPath(options.linked, path)) return
    return {
      fileId: file.fileId, revision: file.revision ?? 0, dirty: changed(file),
      text: file.editor?.doc.toString() ?? contents(file).replace(/\r\n?/g, "\n"),
      base: file.base,
      // A versioned autosave leaves the linked identity and editor revision intact.
      conflict: file.truncated || !!file.error || !!file.incoming || (!!file.saving && !file.libraryVersion),
    }
  }

  function selection(): EditorSelection | undefined {
    const file = options.files.current
    if (!file?.fileId || mounted?.path !== file.path || file.truncated) return
    const folder = workspaceForPath(options.linked, file.path)
    if (!folder) return
    const { from, to } = mounted.view.state.selection.main
    return { workspaceId: folder.id, fileId: file.fileId, path: file.path, revision: file.revision ?? 0, from, to }
  }

  function reveal(path: string, range: Location) {
    if (!mounted || mounted.path !== path) return
    const { from, to } = range
    if (!validRange(range, mounted.view.state.doc.length)) throw new Error("This location is outdated.")
    mounted.view.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true })
    mounted.view.focus()
  }

  function attach(path: string, view: EditorView) {
    mounted = { path, view }
    if (pending?.path === path) {
      const { range } = pending
      pending = undefined
      const request = opening
      queueMicrotask(() => {
        if (request !== opening || mounted?.view !== view || !workspaceForPath(options.linked, path)) return
        if (validRange(range, view.state.doc.length)) reveal(path, range)
      })
    }
    // The toolbar can subscribe before CodeMirror mounts, after the tab change was already delivered.
    notify()
    return () => {
      if (mounted?.view !== view) return
      mounted = undefined
      notify()
    }
  }

  function linked(path: string) {
    if (!workspaceForPath(options.linked, path)) throw new Error("This file is outside the linked workspaces.")
  }

  const access: EditorAccess = {
    workspaces: () => options.linked,
    workspace: (id) => options.linked.find((item) => item.id === id),
    buffer, selection,
    cursorLine() {
      const state = mounted?.view.state
      return state?.doc.lineAt(state.selection.main.head).number
    },
    complete() {
      if (!mounted) return
      mounted.view.focus()
      startCompletion(mounted.view)
    },
    subscribe(onChange) {
      listeners.add(onChange)
      return () => { listeners.delete(onChange) }
    },
    async readFile(path) {
      linked(path)
      const id = libraryFileId(path)
      if (!id) return options.send("file.read", { roomId, path })
      const result = librarySnapshot(await options.send("library.read", { roomId, id }), roomId)
      linked(path)
      if (result.path !== path) throw new Error("The linked file changed.")
      return result
    },
    async browse(path, offset) {
      linked(path)
      if (libraryFileId(path)) throw new Error("A library file has no directory.")
      return options.send("workspace.browse", { roomId, path, offset })
    },
    reveal(input) {
      const live = selection()
      if (!live || input.fileId !== live.fileId || input.workspaceId !== live.workspaceId ||
        input.path !== live.path || input.revision !== live.revision) throw new Error("This location is outdated.")
      reveal(input.path, input)
    },
    async open(path, range) {
      linked(path)
      const request = ++opening
      pending = undefined
      const error = await options.files.open(path)
      if (request !== opening) return
      if (error) throw new Error(error)
      linked(path)
      options.showFiles()
      if (!range) return
      if (mounted?.path === path) reveal(path, range)
      else pending = { path, range }
    },
  }

  return { access, attach, notify, state: () => mounted?.view.state, update(next: EditorOptions) { options = next } }
}

export type EditorHost = ReturnType<typeof editorHost>
