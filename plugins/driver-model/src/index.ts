import type { CoreServices, PluginRegistrations } from "@duck/contracts"
import { createModelDriver } from "./driver"
import { BASE_RULES } from "./prompt"

/** The model driver and the base rules every duck's prompt starts with (§2, §3). */
export default function register(services: CoreServices): PluginRegistrations {
  return {
    drivers: [createModelDriver(services)],
    promptSections: [BASE_RULES],
  }
}
