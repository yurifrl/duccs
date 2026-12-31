import type { Capability, CoreServices, PluginRegistrations } from "@duck/contracts"

import { createCanvasCapability } from "./canvas"
import { docsCapability } from "./docs"
import { filesReadCapability } from "./files-read"
import { htmlCapability } from "./html"
import { mcpCapability } from "./mcp"
import { CHAT_CAPABILITIES, PAGE_CAPABILITIES, registrationsFor } from "./production"
import { saveCapability } from "./save"
import { shellCapability } from "./shell"
import { workspaceCapability } from "./workspace"

export { promptSectionsFor } from "./production"

/** Local publishing, workspace and process tools retain their original prompt positions. */
export function capabilitiesFor(services: CoreServices): Capability[] {
  return [
    ...CHAT_CAPABILITIES,
    htmlCapability,
    ...PAGE_CAPABILITIES,
    workspaceCapability,
    filesReadCapability,
    shellCapability,
    docsCapability,
    saveCapability,
    mcpCapability,
    createCanvasCapability(services.renderers),
  ]
}

export default function register(services: CoreServices): PluginRegistrations {
  return registrationsFor(capabilitiesFor(services))
}
