import {
  MessagePartSchema,
  SurfaceSchema,
  catalogPartType,
  isCatalogLayout,
  type CatalogComponentName,
  type CommandName,
  type CommandPayloads,
  type CommandReplies,
  type DocumentEnvelope,
  type MessagePart,
  type PluginView,
  type Surface,
} from "@duck/contracts"
import { LayoutView, PartView, Text, View, palette, pressable } from "@duck/ui"
import { useEffect, useMemo, useState, type ReactNode } from "react"

import { SpecSchema, type JsonElement, type JsonSpec } from "./spec"

/**
 * The view half of the `json-render` canvas (§6). A tab asks the wire for the
 * surface its duck owns, reads that surface through `surface.read`, and draws
 * the source it answers: layouts through the app's own layout components, and
 * leaves through the component the catalog already has for each.
 *
 * A progress commit or a promoted version arrives as a document patch, which
 * re-reads the surface and redraws it, so a duck's canvas is seen building and
 * then seen finished. `Canvas` is exported to draw one inside a message.
 */

/** The wire, as a view sees it: the same socket the app's own interface uses (§2). */
export type SurfaceSend = <K extends CommandName>(
  type: K,
  payload: CommandPayloads[K],
) => Promise<CommandReplies[K]>

function recordOf(props: unknown): Record<string, unknown> {
  if (props === null || typeof props !== "object" || Array.isArray(props)) return {}
  return { ...props }
}

/** The part a catalog leaf leaves as; only prose is its own part type (§6). */
function partOf(name: CatalogComponentName, props: unknown): MessagePart {
  const type = catalogPartType(name)
  const data = recordOf(props)
  if (type !== "text") return MessagePartSchema.parse({ type, data })
  const { text } = data
  return MessagePartSchema.parse({ type, text: typeof text === "string" ? text : "" })
}

/** `params` is an object on the wire; anything else is the empty one. */
function paramsOf(value: unknown): Record<string, unknown> {
  return recordOf(value)
}

/**
 * The handler an element's `on.click` becomes: it reports the action, its
 * params and the element id to the room. Exported because a surface drawn
 * inline reports the same envelope and there is one place it is built (§6).
 */
export function clickAction(
  send: SurfaceSend,
  place: { surfaceId: string; version: number },
  elementId: string,
  binding: { action: string; params?: unknown },
): () => void {
  return () => {
    void send("surface.action", {
      surfaceId: place.surfaceId,
      version: place.version,
      elementId,
      name: binding.action,
      params: paramsOf(binding.params),
    })
  }
}

/** What one drawn element is handed: where it lives, the source, and the wire. */
interface Drawing {
  spec: JsonSpec
  place: { surfaceId: string; version: number }
  send: SurfaceSend
}

/** One catalog leaf, drawn by the component the app already has for it (§6). */
function Leaf({ name, element }: { name: CatalogComponentName; element: JsonElement }) {
  return <PartView part={partOf(name, element.props)} />
}

/** One element and, through its layout, everything it arranges. */
function Element({ id, drawing }: { id: string; drawing: Drawing }): ReactNode {
  const element = drawing.spec.elements[id]
  if (element === undefined) return null
  const binding = element.on?.click
  const onPress =
    binding === undefined ? undefined : clickAction(drawing.send, drawing.place, id, binding)
  const activation =
    onPress === undefined || binding === undefined
      ? {}
      : pressable(onPress, `${binding.action} from ${id}`)

  return (
    <View data-element-id={id} {...activation}>
      {isCatalogLayout(element.type) ? (
        <LayoutView
          name={element.type}
          props={element.props}
          renderChild={(child) => <Element key={child} id={child} drawing={drawing} />}
        />
      ) : (
        <Leaf element={element} name={element.type} />
      )}
    </View>
  )
}

/**
 * One canvas body, drawn. The app hands it a source it has already read from a
 * surface, so a message that carries a `data-surface` part draws the same tree
 * a tab does.
 */
export function Canvas({
  spec,
  surfaceId,
  version,
  send,
}: {
  spec: JsonSpec
  surfaceId: string
  version: number
  send: SurfaceSend
}): ReactNode {
  return <Element id={spec.root} drawing={{ spec, place: { surfaceId, version }, send }} />
}

/** One answer from `surface.read`: the source, the version, and whether it is a draft. */
interface Read {
  surfaceId: string
  source?: unknown
  version: number
  draft: boolean
  error?: string
}

/** The one canvas tab a surface draws: the duck's own, in this room, on the tab (§6). */
function canvasSurfaceOf(surfaces: readonly Surface[], view: PluginView): Surface | undefined {
  // A surface the host names is drawn as it is, wherever it is placed: an inline one in a message.
  if (view.surfaceId !== undefined) {
    return surfaces
      .filter((surface) => surface.id === view.surfaceId)
      .sort((a, b) => a.version - b.version)
      .at(-1)
  }
  return surfaces
    .filter(
      (surface) =>
        surface.roomId === view.room.id &&
        surface.renderer === "json-render" &&
        surface.placement === "tab" &&
        surface.ownerDuckId === view.tab.duckId,
    )
    .sort((a, b) => a.version - b.version)
    .at(-1)
}

/** The surfaces the wire has shipped so far, newest body per surface id (§11). */
function useSurfaces(view: PluginView): Surface[] {
  const [byId, setById] = useState<Record<string, Surface>>({})

  useEffect(() => {
    const absorb = (documents: readonly DocumentEnvelope[]): void => {
      const next: Record<string, Surface> = {}
      for (const document of documents) {
        if (document.kind !== "surface") continue
        const parsed = SurfaceSchema.safeParse(document.body)
        if (parsed.success) next[parsed.data.id] = parsed.data
      }
      if (Object.keys(next).length === 0) return
      setById((current) => ({ ...current, ...next }))
    }
    const offSnapshot = view.subscribe("snapshot", (payload) => absorb(payload.documents))
    const offPatch = view.subscribe("patch", (payload) => absorb(payload.changes))
    return () => {
      offSnapshot()
      offPatch()
    }
  }, [view])

  return useMemo(() => Object.values(byId), [byId])
}

/**
 * The source one surface currently holds: read once per state it reaches, so a
 * draft a progress commit wrote is drawn as soon as its mark arrives (§6).
 */
function useRead(view: PluginView, surface: Surface | undefined): Read | undefined {
  const [read, setRead] = useState<Read>()
  const surfaceId = surface?.id
  const stamp =
    surface === undefined ? "" : `${surface.id}@${surface.version}:${surface.draft?.sourceHash ?? "-"}`

  useEffect(() => {
    if (surfaceId === undefined) return
    let live = true
    view
      .send("surface.read", { surfaceId })
      .then((reply) => {
        if (!live) return
        setRead({
          surfaceId,
          source: reply.source,
          version: reply.surface.version,
          draft: reply.surface.draft !== undefined,
        })
      })
      .catch((cause: unknown) => {
        if (!live) return
        setRead({
          surfaceId,
          version: 0,
          draft: false,
          error: cause instanceof Error ? cause.message : String(cause),
        })
      })
    return () => {
      live = false
    }
  }, [view, surfaceId, stamp])

  return read
}

/** One line the canvas says in place of drawing anything. */
function Note({ line }: { line: string }) {
  return (
    <View
      borderWidth={1}
      borderColor={palette.line}
      borderStyle="dashed"
      borderRadius={9}
      padding={13}
      gap={6}
    >
      <Text
        fontFamily="mono"
        fontSize={9.5}
        letterSpacing={1.2}
        textTransform="uppercase"
        color={palette.faint}
      >
        canvas
      </Text>
      <Text fontFamily="sans" fontSize={14} fontWeight="700" color={palette.ink}>
        {line}
      </Text>
    </View>
  )
}

/** The first way a source is not a canvas, in the renderer's own words. */
function firstLine(error: {
  issues: readonly { path: readonly PropertyKey[]; message: string }[]
}): string {
  const [issue] = error.issues
  if (issue === undefined) return "this canvas is not readable"
  const at = issue.path.join("/")
  return at === "" ? issue.message : `/${at}: ${issue.message}`
}

/**
 * The mark a canvas header carries (§6): the version it shows, and whether the
 * call that is writing the next one is still running, so a reader knows the body
 * will grow rather than thinking it is final.
 */
export function versionMark(version: number, draft: boolean): string {
  return draft ? `v${version} · building…` : `v${version}`
}

/** One canvas tab, drawn: its title and version, then the source itself (§6). */
function Sheet({ surface, read, send }: { surface: Surface; read: Read; send: SurfaceSend }) {
  const parsed = SpecSchema.safeParse(read.source)
  const mark = versionMark(read.version, read.draft)

  return (
    <View gap={10} data-canvas={surface.id} data-version={read.version}>
      <View flexDirection="row" alignItems="baseline" gap={8}>
        <Text
          fontFamily="mono"
          fontSize={9.5}
          letterSpacing={1.2}
          textTransform="uppercase"
          color={palette.faint}
        >
          canvas
        </Text>
        <Text fontFamily="sans" fontSize={13} fontWeight="700" color={palette.ink}>
          {surface.title}
        </Text>
        <Text fontFamily="mono" fontSize={9.5} color={palette.faint}>
          {mark}
        </Text>
      </View>
      {parsed.success ? (
        <Canvas spec={parsed.data} surfaceId={surface.id} version={read.version} send={send} />
      ) : (
        <Note line={firstLine(parsed.error)} />
      )}
    </View>
  )
}

/**
 * The tab the client mounts this module for: the duck's canvas, fetched and
 * redrawn from the wire, with a quiet mark while a call is still building it.
 *
 * The hooks live in a component, not in the module's default export, because
 * the client calls that export once and renders what it returns.
 */
function CanvasTab({ view }: { view: PluginView }) {
  const surfaces = useSurfaces(view)
  const surface = canvasSurfaceOf(surfaces, view)
  const read = useRead(view, surface)
  const duck = view.ducks.find((candidate) => candidate.id === view.tab.duckId)

  if (surface === undefined) {
    return <Note line={`${duck?.name ?? "This duck"} has not drawn a canvas yet.`} />
  }

  const current = read?.surfaceId === surface.id ? read : undefined
  if (current?.error !== undefined) return <Note line={current.error} />
  if (current?.source === undefined) return <Note line="Reading the canvas…" />
  return <Sheet surface={surface} read={current} send={view.send} />
}

/** Draws one canvas tab from what the wire ships and what `surface.read` answers (§2, §6). */
export default function register(view: PluginView): ReactNode {
  return <CanvasTab view={view} />
}
