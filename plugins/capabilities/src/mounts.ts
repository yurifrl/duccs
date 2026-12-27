import {
  containsPath, HOME_MOUNT, requireLocalPaths, WORK_MOUNT, workspaceForPath, workspaceGrant, type ToolContext,
} from "@duck/contracts"
import { containPath, workspacePath } from "@duck/contracts/watch-paths"

/**
 * The folders a duck may change (§7). Presence of a mount is the permission; this list is the
 * extra rule, so a tool that writes never lands in `/watch` or an installed skill.
 */
export const WRITABLE_MOUNTS: readonly string[] = [WORK_MOUNT, HOME_MOUNT]

/** One path resolved to the host folder behind its mount, or the line that refused it. */
export type MountedPath = { absolute: string; exclude?: string } | { error: string }

/** The mount a duck-earned path sits under: the longest key that names it, and the rest. */
export function mountFor(
  mounts: Readonly<Record<string, string>>,
  path: string,
): { mount: string; rest: string } | undefined {
  let found: string | undefined
  for (const mount of Object.keys(mounts)) {
    if (containsPath(mount, path)) {
      if (found === undefined || mount.length > found.length) found = mount
    }
  }
  return found === undefined ? undefined : { mount: found, rest: path.slice(found.length) }
}

/**
 * Resolves one mount path to the host folder it names, refusing anything that leaves the mount
 * the duck earned (§7). A write also needs a writable mount, so `read_file` may read `/watch`
 * while `write` may not write it.
 */
export async function resolveMountPath(
  mounts: Readonly<Record<string, string>>,
  path: string,
  options: { write?: boolean; ctx?: ToolContext } = {},
): Promise<MountedPath> {
  if (path.includes("\0")) return { error: "A path may not contain a NUL byte." }
  if (!path.startsWith("/")) {
    return { error: "A path is absolute inside a mount, such as /work/notes.md." }
  }

  const named = mountFor(mounts, path)
  const ctx = options.ctx
  const local = ctx && requireLocalPaths(ctx.services)
  if (local && ctx?.services.workspaces) {
    // A Linux project under /home/user must win over the duck's virtual /home.
    // Resolve it on every call so a running turn also sees revocations.
    const { roomId, duckId } = ctx
    const roots = await ctx.services.workspaces.forDuck(roomId, duckId)
    const folder = workspaceForPath(roots, path)
    if (folder) {
      const { access } = workspaceGrant(folder, duckId)
      if (access === "none" || (options.write && access !== "write")) {
        return { error: "This workspace is read-only." }
      }
      const exclude = local.dataDir
      const target = await workspacePath(folder, path, exclude)
      if ("refusal" in target) return { error: target.refusal }
      return { ...target, exclude }
    }
  }
  if (named === undefined) {
    const known = Object.keys(mounts)
    return {
      error:
        known.length === 0
          ? "This duck has no folders mounted."
          : `${path} is not inside a folder this duck has: ${known.join(", ")}.`,
    }
  }
  if (options.write === true && !WRITABLE_MOUNTS.includes(named.mount)) {
    return { error: `${named.mount} is read-only.` }
  }

  const contained = await containPath(mounts[named.mount]!, `.${named.rest}`)
  if (contained === undefined) return { error: `${path} leaves ${named.mount}.` }
  return contained
}

/** The line for the mounts a tool needs but the duck was not granted, or `undefined`. */
export function missingMounts(
  mounts: Readonly<Record<string, string>>,
  needed: readonly string[],
): string | undefined {
  const missing = needed.filter((mount) => mounts[mount] === undefined)
  if (missing.length === 0) return undefined
  return `This duck does not have ${missing.join(" or ")} mounted, so that call cannot run.`
}
