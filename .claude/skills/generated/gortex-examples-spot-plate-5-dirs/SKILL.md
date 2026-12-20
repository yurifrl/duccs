---
name: gortex-examples-spot-plate-5-dirs
description: "Work in the examples/spot-plate +5 dirs area — 254 symbols across 13 files (94% cohesion)"
---

# examples/spot-plate +5 dirs

254 symbols | 13 files | 94% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/art.tsx`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/figure.tsx`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/live.tsx`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/rig.ts`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/test-rig/live.tsx`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/test-rig/rig.ts`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/kit/iso-kit.ts`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/kit/react/draw.tsx`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/kit/react/live.tsx`
- `external-call::stdlib:react`
- `packages/ui/src/blocks/Mermaid.tsx`
- `packages/ui/src/blocks/blocks.test.tsx`

## Key Files

| File | Symbols |
|------|---------|
| `` | parseFromString, removeAttribute, setAttribute, getAttribute |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/art.tsx` | LiquidArt |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/figure.tsx` | SpotPlateFigure |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/live.tsx` | hold, aim, ease, setPoke, nodes, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/rig.ts` | readoutOf, shown, listOf, shown, roundMerge, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/test-rig/live.tsx` | restShown, held, pressAt, calm, local, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/test-rig/rig.ts` | pull, held, member, settled |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/kit/iso-kit.ts` | element, text, holdStill |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/kit/react/draw.tsx` | IsoFigure |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/kit/react/live.tsx` | ref, useStillness, tick, now, latest, ... |
| `external-call::stdlib:react` | react |
| `packages/ui/src/blocks/Mermaid.tsx` | showSource, MermaidBlock, drawn, body, seed, ... |
| `packages/ui/src/blocks/blocks.test.tsx` | render, node |

## Entry Points

- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/test-rig/live.tsx::StretchLive`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/live.tsx::LiquidLive`

## Connected Communities

- **examples/spot-plate +4 dirs** (6 cross-edges)
- **examples/test-rig · releaseRun** (4 cross-edges)
- **src/lib +9 dirs** (4 cross-edges)
- **examples/test-rig · frameOf** (2 cross-edges)
- **spike-node-shim/anatomy · spokenOf** (2 cross-edges)
- **anatomy/scripts +15 dirs** (2 cross-edges)
- **src/shell +5 dirs** (2 cross-edges)
- **src/lib +3 dirs** (1 cross-edges)
- **watcher/src +22 dirs** (1 cross-edges)
- **examples/spot-plate · mergeAt** (1 cross-edges)
- **src/shell +2 dirs · StepsMenu** (1 cross-edges)
- **src/lib +6 dirs** (1 cross-edges)
- **src/shell +6 dirs** (1 cross-edges)
- **examples/spot-plate · rings** (1 cross-edges)
- **ui/src · themeFor** (1 cross-edges)
- **src/shell +2 dirs · pressable** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-1880")
explore(operation:"context", task:"understand examples/spot-plate +5 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:".agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/test-rig/live.tsx::StretchLive"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
