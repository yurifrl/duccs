import { YOU_AUTHOR } from "@duck/contracts"
import type { SurfaceStore } from "../rooms/surfaces"
import type { Core } from "../core"

type Ports = Pick<Core, "commands" | "hooks" | "roomLog" | "wake"> & {
  surfaces: Pick<SurfaceStore, "published" | "read" | "versions">
}

export function registerSurfaces({ commands, surfaces, hooks, roomLog, wake }: Ports): void {
  commands.on("surface.action", async (action) => {
    const stored = await surfaces.read(action.surfaceId)
    if (stored === undefined) throw new Error(`no surface "${action.surfaceId}"`)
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

  commands.on("surface.comment", async (comment) => {
    const draft = await hooks.emit("surface.comment", { comment })
    const stored = await surfaces.read(comment.surfaceId)
    if (stored === undefined) return null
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

  commands.on("surface.read", async (payload) => {
    const stored = await surfaces.read(payload.surfaceId, payload.version)
    if (stored === undefined) throw new Error(`surface "${payload.surfaceId}" not found`)
    const elementIds = extractElementIds(stored.source)
    return { surface: stored.surface, source: stored.source, elementIds }
  })

  commands.on("surface.versions", async (payload) => {
    const versions = await surfaces.versions(payload.surfaceId)
    return { versions }
  })
}

/** Recursively scans source for `id` string properties (§6). */
function extractElementIds(source: unknown): string[] {
  const ids: string[] = []
  function walk(value: unknown): void {
    if (value === null || value === undefined || typeof value !== "object") return
    if (Array.isArray(value)) {
      for (const item of value) walk(item)
    } else {
      for (const val of Object.values(value)) {
        walk(val)
      }
      if (
        "id" in (value as Record<string, unknown>) &&
        typeof (value as Record<string, unknown>).id === "string"
      ) {
        ids.push((value as Record<string, unknown>).id as string)
      }
    }
  }
  walk(source)
  return ids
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
