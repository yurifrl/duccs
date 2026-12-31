import { FILES_TAB_TYPE, type PluginRegistrations } from "@duck/contracts"

/** Both modes provide the channel tab. Only the local entry point imports disk hooks and tasks. */
export default function registerFiles(): PluginRegistrations {
  return { tabTypes: [{ id: FILES_TAB_TYPE, title: "files", channel: true }] }
}
