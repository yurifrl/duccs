import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

import type {
  CoreServices,
  Provider,
  ProviderModel,
  ProviderSource,
  ProviderStatus,
} from "@duck/contracts"

import { CLAUDE_DRIVER_ID, CLAUDE_MODELS_KEY } from "./driver"

/** The provider a duck names to run on the Claude agent (§3). */
const CLAUDE_PROVIDER_ID = "claude"

/**
 * The models a Claude account starts from, before a turn has told the driver what it may use: the
 * ids the agent takes today. A turn replaces them with the account's own list, which the driver
 * leaves under `CLAUDE_MODELS_KEY` (§3).
 */
const CANDIDATE_MODELS: readonly ProviderModel[] = [
  { id: "claude-opus-5-5", name: "Opus 5.5" },
  { id: "claude-sonnet-5-5", name: "Sonnet 5.5" },
  { id: "claude-haiku-5-5", name: "Haiku 5.5" },
  { id: "claude-fable-5-2", name: "Fable 5.2" },
]

/**
 * The Claude agent as a provider (§3): a duck whose model names it runs on `claude-agent` instead of
 * the bundled engine. The list is read on every turn, so it answers from what it already holds: the
 * models the driver last saw, and the sign-in the machine already has.
 */
export function claudeProvider(services: CoreServices): ProviderSource {
  return {
    id: CLAUDE_PROVIDER_ID,
    async list(): Promise<Provider[]> {
      const listed = await services.state.get<ProviderModel[]>(CLAUDE_MODELS_KEY)
      return [
        {
          id: CLAUDE_PROVIDER_ID,
          name: "Claude",
          driver: CLAUDE_DRIVER_ID,
          status: signIn(),
          models: listed ?? [...CANDIDATE_MODELS],
        },
      ]
    },
  }
}

/**
 * Whether the agent has a sign-in, as cheaply as it can be known (§3): a key or token in the
 * environment, else the credential file the SDK reads on this machine. The file is only checked for,
 * never read.
 */
function signIn(): ProviderStatus {
  if (process.env.ANTHROPIC_API_KEY !== undefined) {
    return { state: "connected", line: "API key from the environment" }
  }
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN !== undefined) {
    return { state: "connected", line: "token from the environment" }
  }
  const configDir = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude")
  if (existsSync(join(configDir, ".credentials.json"))) {
    return { state: "connected", line: "signed in on this machine" }
  }
  return {
    state: "not-connected",
    line: "not signed in: run `claude login`, or set ANTHROPIC_API_KEY",
  }
}
