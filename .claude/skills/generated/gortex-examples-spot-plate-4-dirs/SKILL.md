---
name: gortex-examples-spot-plate-4-dirs
description: "Work in the examples/spot-plate +4 dirs area — 735 symbols across 10 files (91% cohesion)"
---

# examples/spot-plate +4 dirs

735 symbols | 10 files | 91% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/drops.ts`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/fan.ts`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/geometry.ts`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/rig.ts`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/test-rig/geometry.ts`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/test-rig/pose.ts`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/test-rig/view.ts`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/kit/iso-kit.ts`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/kit/react/draw.tsx`

## Key Files

| File | Symbols |
|------|---------|
| `` | from |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/drops.ts` | lit, edge, fade, before, mid, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/fan.ts` | length, dx, z, tip, angle, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/geometry.ts` | by, points, ax, r, count, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/spot-plate/rig.ts` | unitView, ys, points, at, left, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/test-rig/geometry.ts` | z, cz, segment, cylinder, cy, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/test-rig/pose.ts` | GlassPaths |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/test-rig/view.ts` | up, ys, b, minus, right, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/kit/iso-kit.ts` | a, points, thousandth, projection, rows, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/kit/react/draw.tsx` | tenth, SolidProps, WireProps, LineProps, Line, ... |

## Connected Communities

- **anatomy/scripts +15 dirs** (31 cross-edges)
- **watcher/src +22 dirs** (7 cross-edges)
- **market/src +17 dirs** (3 cross-edges)
- **render-json-render/src +17 dirs** (3 cross-edges)
- **src/rooms +9 dirs** (3 cross-edges)
- **. +3 dirs · toFixed** (2 cross-edges)
- **examples/test-rig +3 dirs** (2 cross-edges)
- **. +1 dirs · DV** (2 cross-edges)
- **examples/spot-plate · rulerOf** (1 cross-edges)
- **poc/spike-real-provider +8 dirs** (1 cross-edges)
- **. +11 dirs · charCodeAt** (1 cross-edges)
- **anatomy/kit · escape · iso-kit · draw** (1 cross-edges)
- **examples/spot-plate +5 dirs** (1 cross-edges)
- **. +1 dirs · sample** (1 cross-edges)
- **examples/spot-plate · countY** (1 cross-edges)
- **examples/spot-plate · fieldOf** (1 cross-edges)
- **examples/spot-plate · rings** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-99")
explore(operation:"context", task:"understand examples/spot-plate +4 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
