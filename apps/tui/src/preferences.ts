import { defaultLeader, leaders } from "./shortcuts"

/** Both the file reader and the controls use these choices. No host settings belong here. */
export const preferences = {
  leader: { label: "Leader key", choices: leaders, initial: defaultLeader },
  showRooms: { label: "Room list", choices: [true, false], initial: true },
  showContext: { label: "Context panel", choices: [true, false], initial: true },
  composerLines: { label: "Message box lines", choices: [1, 2, 3, 4, 5, 6], initial: 2 },
} as const

type Key = keyof typeof preferences
export type TuiConfig = { readonly [K in Key]: (typeof preferences)[K]["choices"][number] }
export const preferenceKeys = Object.keys(preferences) as Key[]
export const defaults: TuiConfig = Object.fromEntries(preferenceKeys.map(key => [key, preferences[key].initial])) as TuiConfig

/** Refuse unknown keys so a save cannot silently erase a newer or misspelled option. */
export function parsePreferences(input: unknown): TuiConfig {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Expected a preferences object")
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(preferences, key) || !preferences[key as Key].choices.some(choice => choice === value)) {
      throw new Error("Unsupported TUI preference")
    }
  }
  return { ...defaults, ...input }
}
