import {
  catalogPart,
  isCatalogLayout,
  type CatalogComponentName,
  type CommandName,
  type CommandPayloads,
  type CommandReplies,
  type PluginView,
  type Surface,
} from "@duck/contracts"
import { LayoutView, PartView, Text, View, palette, pressable, useCanvas } from "@duck/ui"
import type { ReactNode } from "react"

import { paramsOf, SpecSchema, type JsonElement, type JsonSpec } from "./spec"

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
  try {
    return <PartView part={catalogPart(name, element.props)} />
  } catch {
    return <Note line={`${name} unavailable`} />
  }
}

/** One element and, through its layout, everything it arranges. */
function Element({ id, drawing }: { id: string; drawing: Drawing }): ReactNode {
  const element = drawing.spec.elements[id]
  if (element === undefined) return <Note line="Element unavailable" />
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
function Sheet({ surface, source, send }: { surface: Surface; source: unknown; send: SurfaceSend }) {
  const parsed = SpecSchema.safeParse(source)
  const mark = versionMark(surface.version, surface.draft !== undefined)

  return (
    <View gap={10} data-canvas={surface.id} data-version={surface.version}>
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
        <Canvas spec={parsed.data} surfaceId={surface.id} version={surface.version} send={send} />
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
  const { reply, error } = useCanvas(view, "json-render")
  if (!reply) return <Note line={error ?? "Reading the canvas…"} />
  return <Sheet surface={reply.surface} source={reply.source} send={view.send} />
}

/** Draws one canvas tab from what the wire ships and what `surface.read` answers (§2, §6). */
export default function register(view: PluginView): ReactNode {
  return <CanvasTab view={view} />
}
