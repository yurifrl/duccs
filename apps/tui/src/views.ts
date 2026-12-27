import type { CatalogBlock, SurfaceAlternative, TextPart } from "@duck/contracts"

type Hunk = Extract<CatalogBlock, { type: "data-edit" }>["data"]["hunks"][number]

export interface Views {
  alternative(part: CatalogBlock): TextPart | undefined
  diffLine(hunk: Hunk): string
  surfaces: ReadonlyMap<string, SurfaceAlternative>
}

export function composeViews(bundle: Omit<Views, "surfaces"> & { surfaces: readonly SurfaceAlternative[] }): Views {
  const surfaces = new Map<string, SurfaceAlternative>()
  for (const entry of bundle.surfaces) {
    if (surfaces.has(entry.renderer)) throw new Error(`Duplicate surface view for ${entry.renderer}`)
    surfaces.set(entry.renderer, entry)
  }
  return { ...bundle, surfaces }
}
