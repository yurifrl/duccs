import { MARKET_TIERS, type MarketEntry, type MarketTier } from "@duck/contracts"

/**
 * The kinds the marketplace screen lists, in the order the sidebar shows them
 * (§9). A plugin has a catalog kind but no row on this screen.
 */
export const MARKET_LIST_KINDS = ["duck", "skill"] as const
export type MarketListKind = (typeof MARKET_LIST_KINDS)[number]

/** How many rows of each listed kind a catalog holds: the counts the sidebar shows (§9). */
export function marketCountsOf(entries: readonly MarketEntry[]): Record<MarketListKind, number> {
  return {
    duck: entries.filter((entry) => entry.kind === "duck").length,
    skill: entries.filter((entry) => entry.kind === "skill").length,
  }
}

/** A tier a catalog can be narrowed to: any tier but featured, which has its own shelf. */
type FilterableTier = Exclude<MarketTier, "featured">

/** What the tier filter can be set to: one tier, or every tier at once. */
export type MarketTierFilter = "all" | FilterableTier

/** The choices the tier filter offers (§9), read off the tiers a catalog entry carries. */
export const MARKET_FILTER_TIERS: readonly MarketTierFilter[] = [
  "all",
  ...MARKET_TIERS.filter((tier): tier is FilterableTier => tier !== "featured"),
]
