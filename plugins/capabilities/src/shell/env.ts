import { HOME_MOUNT } from "@duck/contracts"
import { resolve } from "node:path"

/**
 * The folder holding the `node` shim this plugin ships (§7). Resolved from this module, not from
 * the working folder: a command's cwd is the duck's /work, never the app's own install.
 */
export const SHELL_BIN_DIR = resolve(import.meta.dir, "../../bin")

/**
 * The environment name for a mount (§7): `/work` is `DUCC_WORK`, `/skills/node-docs` is
 * `DUCC_SKILLS_NODE_DOCS`. A shell cannot read a `/` in a name, so every run of characters
 * that is not alphanumeric becomes one `_`.
 */
export function mountEnvName(mount: string): string {
  const name = mount.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase()
  return `DUCC_${name}`
}

/**
 * What a duck's shell inherits from the app's environment (§7), and all it inherits: a command needs
 * to know where it is, who it is and what language it speaks. Every other variable belongs to the
 * person who started the core — the provider keys the model catalog reads among them — and a shell a
 * duck writes must never see them.
 */
export const SHELL_ENV_INHERITED = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "TERM",
  "TMPDIR",
  "TMP",
  "TEMP",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TZ",
] as const

/**
 * The environment one `bash` call runs in (§7): the variables above, taken from the app's
 * environment where it has them, plus every folder the duck earned under its mount name, plus the
 * shim folder at the front of `PATH` and the Bun the core runs on named for that shim — so `node`
 * is Bun even when the command's own `PATH` names no Node at all.
 */
export function shellEnv(
  mounts: Readonly<Record<string, string>>,
  base: Readonly<Record<string, string | undefined>> = process.env,
): Record<string, string> {
  const env: Record<string, string> = {}
  for (const name of SHELL_ENV_INHERITED) {
    const value = base[name]
    if (value !== undefined) env[name] = value
  }
  for (const [mount, hostDir] of Object.entries(mounts)) env[mountEnvName(mount)] = hostDir

  // A duck's shell lives in the duck's own home, so `ls ~` shows what it made rather than the
  // person's files: `/home` is a mount like any other, and presence is the permission (§7).
  const home = mounts[HOME_MOUNT]
  if (home !== undefined) env.HOME = home

  const path = env.PATH
  env.PATH = path === undefined || path === "" ? SHELL_BIN_DIR : `${SHELL_BIN_DIR}:${path}`
  env.BUN_SHIM_TARGET = process.execPath

  return env
}
