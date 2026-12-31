import { resolve } from "node:path"

/** Keep this resolution level with the server entry in both source and bundled form.
 * Shell commands run in /work and must always find this plugin's Node shim. */
export const SHELL_BIN_DIR = resolve(import.meta.dir, "../bin")
