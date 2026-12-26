import type { Extension } from "@codemirror/state"
import {
  type ChannelWorkspace, type ComposerContext, type DuckSpec, type ModelRef, type PluginViewModule,
  type RegisteredCapability, type ReviewState, type Room, type WorkspaceController, type WorkspaceView,
} from "@duck/contracts"
import { Drawn, usePluginModule, ViewBoundary } from "@duck/ui"
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react"

import type { DockPanel } from "./ChatDock"
import type { Core } from "./connection/use-core"
import { editorHost, type EditorHost } from "./files/editor-host"
import type { Files } from "./files/use-files"

interface Options extends Pick<Core, "invoke" | "send" | "subscribe" | "onPrivate"> {
  room?: Room
  capabilities: readonly RegisteredCapability[]
  ducks: DuckSpec[]
  files: Files
  linked: readonly ChannelWorkspace[]
  live: boolean
  defaultModel?: ModelRef
  logEpoch: number
  reviews: readonly ReviewState[]
  activate(key: string): void
  openThread(id: string): void
  compose(context: ComposerContext): void
  notify(message: string): void
  openCommands(): void
}

interface Binding {
  url: string
  editor: EditorHost
  view: WorkspaceView
  module: PluginViewModule
  controller?: WorkspaceController
  extensions: readonly Extension[]
}

const panelKey = (...parts: string[]) => parts.map(encodeURIComponent).join(":")

interface OwnerProps {
  pluginId: string
  current: { current: Options }
  editor: EditorHost
  register(pluginId: string, binding: Binding): () => void
  reviewStatus(rootId: string, outdated: boolean): void
}

/** Import and validate each owner once, even if it contributes multiple editor actions and panels. */
function Owner({ pluginId, current, editor, register, reviewStatus }: OwnerProps) {
  const { url, module, signal, error } = usePluginModule(pluginId)
  useLayoutEffect(() => {
    if (!module || !signal || signal.aborted) return
    const lifetime = new AbortController()
    const active = AbortSignal.any([signal, lifetime.signal])
    const view: WorkspaceView = {
      pluginId, signal: active, editor: editor.access,
      get room() { return current.current.room! },
      get ducks() { return current.current.ducks },
      get reviews() { return current.current.reviews },
      get defaultModel() { return current.current.defaultModel },
      get logEpoch() { return current.current.logEpoch },
      send: current.current.send, subscribe: current.current.subscribe,
      invoke: current.current.invoke,
      onPrivate(handler) {
        const stop = current.current.onPrivate(pluginId, handler)
        active.addEventListener("abort", stop, { once: true })
        return stop
      },
      activate: (id, key) => current.current.activate(panelKey(pluginId, id, key)),
      compose: (context) => current.current.compose(context),
      openThread: (rootId) => current.current.openThread(rootId),
      reviewStatus,
      notify: (message) => current.current.notify(message),
      openCommands: () => current.current.openCommands(),
    }
    try {
      const controller = module.workspace?.(view)
      const extensions = current.current.capabilities.flatMap((cap) =>
        cap.pluginId === pluginId ? (cap.editorExtensions ?? []).flatMap((key) =>
          module.editorExtensions![key]!({ ...view, capabilityId: cap.id, controller }) as readonly Extension[]) : [])
      const remove = register(pluginId, { editor, view, url, module, controller, extensions })
      return () => {
        lifetime.abort()
        remove()
      }
    } catch {
      lifetime.abort()
      view.notify("The " + pluginId + " workspace could not start.")
    }
  }, [current, pluginId, module, url, signal, editor, register, reviewStatus])
  return error ? <span role="status">{pluginId} unavailable · {error}</span> : null
}

export function usePluginWorkspace(options: Options) {
  const { room, files, linked, capabilities, live, logEpoch } = options
  const current = useRef(options)
  current.current = options
  const roomId = room?.id ?? ""
  const scope = { files, linked, send: options.send, showFiles: () => current.current.activate("files") }
  const editor = useMemo(() => editorHost(roomId, scope), [roomId])
  editor.update(scope)
  const [installed, setInstalled] = useState<Record<string, Binding>>({})
  const [outdated, setOutdated] = useState<Record<string, boolean>>({})
  const reviewStatus = useCallback((rootId: string, value: boolean) => {
    setOutdated((prior) => prior[rootId] === value ? prior : { ...prior, [rootId]: value })
  }, [])
  const register = useCallback((owner: string, binding: Binding) => {
    setInstalled((all) => ({ ...all, [owner]: binding }))
    return () => setInstalled((all) => {
      if (all[owner] !== binding) return all
      const { [owner]: removed, ...rest } = all
      return rest
    })
  }, [])

  const owners = [...new Set(capabilities.flatMap((cap) =>
    cap.pluginId && (cap.panels?.length || cap.editorExtensions?.length) ? [cap.pluginId] : []))]
  const bindings = useMemo(() => Object.values(installed).filter((binding) =>
    binding.editor === editor && !binding.view.signal.aborted), [editor, installed])
  const extensions = useMemo(() => bindings.flatMap((binding) => binding.extensions), [bindings])
  const links = JSON.stringify(linked.map(({ id, root, kind }) => [id, root, kind]))
  const reviewVersions = options.reviews.map((state) => state.messageId).join("/")
  useLayoutEffect(editor.notify, [editor, files.tabs, files.selected, links, reviewVersions, bindings])
  const ownersUI = room && live && owners.map((pluginId) => (
    <Owner key={JSON.stringify([room.id, logEpoch, pluginId])} pluginId={pluginId}
      current={current} editor={editor} register={register} reviewStatus={reviewStatus} />
  ))

  const panels: DockPanel[] = capabilities.flatMap((cap) => (cap.panels ?? []).map((panel) => {
    const binding = bindings.find((item) => item.view.pluginId === cap.pluginId)
    const entry = binding?.module.panels?.[panel.view]
    return {
      key: panelKey(cap.pluginId ?? "", cap.id, panel.id), title: panel.title, order: panel.order ?? 0,
      content: binding && entry ? (
        <ViewBoundary key={binding.url}>
          <Drawn entry={entry} input={{ ...binding.view, controller: binding.controller, panelId: panel.id, capabilityId: cap.id }} />
        </ViewBoundary>
      ) : <p role="status">{panel.title} unavailable</p>,
    }
  })).sort((a, b) => a.order - b.order)

  function contributions(slot: "toolbar" | "status") {
    return bindings.map(({ controller, view, url }) => {
      const entry = controller?.[slot]
      return entry && <ViewBoundary key={url}><Drawn entry={entry} input={view} /></ViewBoundary>
    })
  }
  const controllers = bindings.flatMap(({ controller }) => controller ? [controller] : [])
  const ask = controllers.find((item) => item.ask)?.ask
  const selectProject = controllers.find((item) => item.selectProject)?.selectProject
  const review = controllers.find((item) => item.review)?.review
  return {
    ownersUI, editor, panels, extensions, selectProject, ask, review, outdated,
    toolbar: contributions("toolbar"), status: contributions("status"), controllers,
  }
}
