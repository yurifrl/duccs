import { isDeepStrictEqual } from "node:util"
import { CommandError, type CoreServices, type StoredSurface, type Surface, YOU_AUTHOR } from "@duck/contracts"
import type { SurfaceStore } from "../rooms/surfaces"
import type { Core } from "../core"

type Ports = Pick<Core, "commands" | "hooks" | "roomLog" | "wake"> & {
  surfaces: Pick<SurfaceStore, "published" | "read" | "versions">
  renderers: CoreServices["renderers"]
}

/** A scoped reference can only resolve to a published version of the named page in its room. */
function checkReference(ref: { roomId?: string; surfaceId: string; version?: number }, surface: Surface): void {
  if (ref.roomId === undefined) return
  if (surface.roomId !== ref.roomId || surface.id !== ref.surfaceId || surface.draft
    || (ref.version !== undefined && surface.version !== ref.version)) {
    throw new CommandError("refused", "Surface version unavailable in this room.")
  }
}

export function registerSurfaces({ commands, surfaces, renderers, hooks, roomLog, wake }: Ports): void {
  function checkElement(ref: { roomId?: string; surfaceId: string; version: number; elementId: string }, stored?: StoredSurface) {
    if (!ref.roomId) return
    if (!stored) throw new CommandError("refused", "Surface unavailable.")
    checkReference(ref, stored.surface)
    const ids = renderers.get(stored.surface.renderer)?.elementIds(stored.source)
    if (!ids?.includes(ref.elementId)) throw new CommandError("refused", "Unknown surface element.")
  }

  commands.on("surface.action", async (action) => {
    const stored = await surfaces.read(action.surfaceId)
    checkElement(action, stored)
    if (stored === undefined) throw new Error(`no surface "${action.surfaceId}"`)
    if (action.roomId) {
      const actions = renderers.get(stored.surface.renderer)?.actions?.(stored.source)
      if (!actions?.some(({ elementId, name, params }) => elementId === action.elementId
        && name === action.name && isDeepStrictEqual(params, action.params))) {
        throw new CommandError("refused", "This action is unavailable on the current page.")
      }
    }
    const raised = await hooks.emit("surface.action", {
      surfaceId: action.surfaceId,
      version: action.version,
      elementId: action.elementId,
      name: action.name,
      params: action.params,
    })
    // Three routes, in this order: a handler owns it, an `ask_user` is waiting
    // on it, or the duck that built the surface is woken with the press (§6).
    const outcome =
      raised.kind === "unhandled"
        ? {
            kind: "wake" as const,
            duckId: stored.surface.ownerDuckId,
            input: actionInput(action, stored.surface.version),
          }
        : raised
    if (outcome.kind === "wake") {
      await wake({
        kind: "call",
        id: `action_${action.surfaceId}`,
        roomId: stored.surface.roomId,
        duckId: outcome.duckId,
        input: outcome.input,
      })
    }
    return outcome
  })

  commands.on("surface.comment", async (payload) => {
    const stored = await surfaces.read(payload.surfaceId)
    checkElement(payload, stored)
    if (stored === undefined) return null
    const { roomId: _scope, ...comment } = payload
    const draft = await hooks.emit("surface.comment", { comment })
    // A comment is a room message that points at the surface it is written on,
    // and the wake that follows is the `comment` trigger's, not a call (§6).
    await roomLog.append({
      roomId: stored.surface.roomId,
      author: YOU_AUTHOR,
      parts: [{ type: "text", text: comment.text }],
      refs: [{ kind: "surface", id: comment.surfaceId }],
    })
    await wake(
      {
        kind: "comment",
        id: `comment_${comment.surfaceId}`,
        roomId: stored.surface.roomId,
        comment,
      },
      draft.wake ?? [],
    )
    return null
  })

  commands.on("surface.list", async ({ roomId }) => ({
    surfaces: await surfaces.published(roomId),
  }))

  commands.on("surface.read", async (payload, client) => {
    const stored = await surfaces.read(payload.surfaceId, payload.version)
    if (stored === undefined) throw new Error(`surface "${payload.surfaceId}" not found`)
    const { surface, source } = stored
    checkReference(payload, surface)
    const renderer = renderers.get(surface.renderer)
    const elementIds = renderer?.elementIds(source) ?? []
    const actions = client.surface === "tui" ? renderer?.actions?.(source) : undefined
    return { surface, source, elementIds, ...(actions?.length ? { actions } : {}) }
  })

  commands.on("surface.versions", async (payload) => {
    const versions = await surfaces.versions(payload.surfaceId)
    for (const surface of versions) checkReference(payload, surface)
    return { versions }
  })
}

/**
 * What the duck that owns a surface is told when nobody handled a press (§6):
 * the element, the component's action, its parameters, and the version pressed.
 */
function actionInput(
  action: {
    surfaceId: string
    version: number
    elementId: string
    name: string
    params: Record<string, unknown>
  },
  current: number,
): string {
  const params = JSON.stringify(action.params)
  const version =
    action.version === current
      ? `v${current}`
      : `v${action.version} (the surface is now v${current})`
  return [
    `\`${action.name}\` was pressed on element "${action.elementId}" of surface ${action.surfaceId} ${version}.`,
    `Parameters: ${params}`,
  ].join("\n")
}
