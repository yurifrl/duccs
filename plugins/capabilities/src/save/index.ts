import type { Capability } from "@duck/contracts"
import { z } from "zod"

import { saveTool } from "./tool"

/**
 * The `save` capability's prompt section (§3). Targets belong to the app, not the duck, so the
 * section says how to pick one and when a save is worth making, never which ones exist.
 */
export const SAVE_PROMPT = [
  "`save` writes one message, or one surface version, into the person's own folder through a save",
  "target. Use it when they ask for a file, a copy or a download: a message they want kept, or a page,",
  "canvas or text surface they want on disk.",
  "",
  "Name a target the app lists; each one picks its own folder, file name and format, so the same",
  "message can land as markdown here and as a note there. A save is a real write outside the room:",
  "save the finished thing rather than every draft, and report the path it answers with.",
].join("\n")

/**
 * The `save` capability (§10). The targets reach the tool through `services.save`, which the host
 * fills from the targets the plugins registered, so the capability needs no seam of its own.
 */
export const saveCapability: Capability = {
  id: "save",
  description: "Save a message or a surface into the person's folder through a save target.",
  configSchema: z.object({}),
  tools: [saveTool],
  promptSection: SAVE_PROMPT,
  // A recorder renders the save into the preview column and writes nothing, so a replay never
  // touches the person's folder (§3, §10).
  replay: "recorded",
}
