import type { CoreServices, PluginRegistrations } from "@duck/contracts"

import { channelAgentDriver } from "./driver"
import { channelAgentCapability } from "./handoff"

/**
 * The channel agent plugin (§4): the driver that runs a channel's own agent and the capability that
 * carries its settings and its hand-off tool. The core decides when the agent is asked (a message
 * that names no duck, in a channel that turned it on); this plugin decides who it picks.
 */
export default function register(services: CoreServices): PluginRegistrations {
  return {
    drivers: [channelAgentDriver(services)],
    capabilities: [channelAgentCapability],
  }
}
