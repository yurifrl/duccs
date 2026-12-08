import {
  SurfaceSchema,
  catalogPartType,
  isCatalogLayout,
  type CatalogComponentName,
  type CatalogLayoutName,
  type DocumentEnvelope,
  type MessagePart,
  type PluginView,
  type Surface,
} from "@duck/contracts"
import { PartView, Text, palette } from "@duck/ui"
import type { ComponentRenderProps } from "@openuidev/lang-core"
import { Renderer } from "@openuidev/react-lang"
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react"

import { catalogName, openuiLibrary } from "./library"

/**
 * The view half of the OpenUI canvas (§6): it asks the core for the surface its
 * tab draws, reads the program through `surface.read`, and draws that program
 * with the app's own catalog components. A progress commit or a new version
 * arrives as a patch, which re-reads the surface and redraws it.
 *
 * The program is the only thing that holds what the canvas shows, so the view
 * keeps no copy of it beyond the answer it was last given.
 */

/** How one container spaces what it draws. */
const GAP = { tight: 4, normal: 9, loose: 15 } as const

/** How a row lines its children up. */
const ALIGN = { start: "flex-start", center: "center", end: "flex-end" } as const

/** How a band is toned: quiet is the page, accent says look here, danger warns. */
const TONE: Record<string, CSSProperties> = {
  quiet: { background: palette.paper, borderColor: palette.line },
  accent: { background: palette.accentSoft, borderColor: palette.accentLine },
  danger: { background: palette.paper, borderColor: palette.dangerFg },
}

/** What the OpenUI runtime hands one element's component: its props, and how it draws a child. */
type ElementProps = ComponentRenderProps<Record<string, unknown>, ReactNode>

/** The part a catalog leaf leaves as; only prose is its own part type (§6). */
function partOf(name: CatalogComponentName, props: Record<string, unknown>): MessagePart {
  const type = catalogPartType(name)
  return (
    type === "text" ? { type: "text", text: String(props.text) } : { type, data: props }
  ) as MessagePart
}

/** One catalog leaf, drawn by the component the app already has for it (§6). */
function Leaf({ name, props }: { name: CatalogComponentName; props: Record<string, unknown> }) {
  return <PartView part={partOf(name, props)} />
}

/**
 * One container, drawing the elements it names in the order it names them: a
 * section frames a run, columns split the width between its children, and a
 * card or a band boxes what it holds. Density is the view's business (§6).
 */
function Container({
  layout,
  props,
  renderNode,
}: ElementProps & { layout: CatalogLayoutName }) {
  const children = Array.isArray(props.children) ? props.children : []
  const draw = (child: unknown, key: number, style?: CSSProperties) => (
    <div key={key} style={style}>
      {renderNode(child)}
    </div>
  )

  switch (layout) {
    case "section":
      return (
        <div data-layout="section" style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          <Text fontFamily="sans" fontSize={15} fontWeight="700" lineHeight="20px" color={palette.ink}>
            {String(props.title ?? "")}
          </Text>
          {children.map((child, index) => draw(child, index))}
        </div>
      )
    case "band": {
      const tone = TONE[String(props.tone ?? "quiet")] ?? TONE.quiet
      return (
        <div
          data-layout="band"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 9,
            padding: 12,
            borderWidth: 1,
            borderStyle: "solid",
            borderRadius: 11,
            ...tone,
          }}
        >
          {children.map((child, index) => draw(child, index))}
        </div>
      )
    }
    case "stack": {
      const gap = GAP[(props.gap as keyof typeof GAP) ?? "normal"] ?? GAP.normal
      return (
        <div data-layout="stack" style={{ display: "flex", flexDirection: "column", gap }}>
          {children.map((child, index) => draw(child, index))}
        </div>
      )
    }
    case "row":
      return (
        <div
          data-layout="row"
          style={{
            display: "flex",
            flexDirection: "row",
            gap: GAP.normal,
            alignItems: ALIGN[(props.align as keyof typeof ALIGN) ?? "start"] ?? ALIGN.start,
          }}
        >
          {children.map((child, index) => draw(child, index))}
        </div>
      )
    case "columns": {
      const weights = Array.isArray(props.weights) ? props.weights : []
      return (
        <div
          data-layout="columns"
          style={{ display: "flex", flexDirection: "row", alignItems: "stretch", gap: 12 }}
        >
          {children.map((child, index) =>
            draw(child, index, {
              flexGrow: typeof weights[index] === "number" ? (weights[index] as number) : 1,
              flexShrink: 1,
              flexBasis: 0,
              minWidth: 0,
            }),
          )}
        </div>
      )
    }
    case "card":
      return (
        <div
          data-layout="card"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 7,
            padding: 13,
            borderWidth: 1,
            borderStyle: "solid",
            borderColor: palette.line,
            borderRadius: 11,
            background: palette.paper,
          }}
        >
          {typeof props.title === "string" ? (
            <Text fontFamily="sans" fontSize={13} fontWeight="700" color={palette.ink}>
              {props.title}
            </Text>
          ) : null}
          {typeof props.detail === "string" ? (
            <Text fontFamily="mono" fontSize={9.5} color={palette.faint}>
              {props.detail}
            </Text>
          ) : null}
          {children.map((child, index) => draw(child, index))}
        </div>
      )
  }
}

/** One element's React type: a leaf drawn by its block, a container by its layout. */
type ElementFunction = (props: ElementProps) => ReactNode

const library = openuiLibrary<ElementFunction>((element) => {
  const name = catalogName(element)
  if (name === undefined) return () => null
  if (isCatalogLayout(name)) {
    const layout = name
    return (props: ElementProps) => <Container layout={layout} {...props} />
  }
  const leaf = name as CatalogComponentName
  return (props: ElementProps) => <Leaf name={leaf} props={props.props} />
})

/** The one canvas tab a surface draws: the duck's own, in this room, placed on the tab (§6). */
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
        surface.renderer === "openui" &&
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

/** One answer from `surface.read`: the program, the version it belongs to, and whether it is a draft. */
interface Read {
  surfaceId: string
  source?: string
  version: number
  draft: boolean
  error?: string
}

/**
 * The program one surface currently holds: read once per state it reaches, so a
 * draft a progress commit wrote is drawn as soon as its mark arrives (§6).
 */
function useRead(view: PluginView, surface: Surface | undefined): Read | undefined {
  const [read, setRead] = useState<Read>()
  const surfaceId = surface?.id
  const stamp =
    surface === undefined
      ? ""
      : `${surface.id}@${surface.version}:${surface.draft?.sourceHash ?? "-"}`

  useEffect(() => {
    if (surfaceId === undefined) return
    let live = true
    view
      .send("surface.read", { surfaceId })
      .then((reply) => {
        if (!live) return
        setRead({
          surfaceId,
          source: typeof reply.source === "string" ? reply.source : undefined,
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
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        padding: 13,
        borderWidth: 1,
        borderStyle: "dashed",
        borderColor: palette.line,
        borderRadius: 11,
      }}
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
    </div>
  )
}

/** One canvas, drawn: its title and version, then the program itself. */
function Sheet({ surface, read }: { surface: Surface; read: Read }) {
  return (
    <div
      data-canvas={surface.id}
      data-version={read.version}
      style={{ display: "flex", flexDirection: "column", gap: 10, padding: 13 }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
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
          {`v${read.version}${read.draft ? " · draft" : ""}`}
        </Text>
      </div>
      <Renderer response={read.source ?? null} library={library} />
    </div>
  )
}

/** Draws one canvas tab from what the wire ships and what `surface.read` answers (§2, §6). */
export default function mount(view: PluginView): ReactNode {
  // The host calls this as a plain function, so the hooks live in a component it returns.
  return <CanvasTab view={view} />
}

function CanvasTab({ view }: { view: PluginView }): ReactNode {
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
  return <Sheet surface={surface} read={current} />
}
