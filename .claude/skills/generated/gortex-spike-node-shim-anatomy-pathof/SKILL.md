---
name: gortex-spike-node-shim-anatomy-pathof
description: "Work in the spike-node-shim/anatomy · pathOf area — 289 symbols across 6 files (96% cohesion)"
---

# spike-node-shim/anatomy · pathOf

289 symbols | 6 files | 96% cohesion

## When to Use

Use this skill when working on files in:
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/arcade-cabinet/arcade-cabinet-light.html`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/arcade-cabinet/arcade-cabinet.html`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/arcade-cabinet/build.mjs`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/arcade-cabinet/live.js`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/arcade-cabinet/parts.mjs`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/kit/audit.mjs`

## Key Files

| File | Symbols |
|------|---------|
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/arcade-cabinet/arcade-cabinet-light.html` | side, dotsOf, sub3, ringBand, vertexNormal, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/arcade-cabinet/arcade-cabinet.html` | say, depth, drawCoins, stickStep, split, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/arcade-cabinet/build.mjs` | lane, chPoint, monPoint, cpPoint, at, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/arcade-cabinet/live.js` | stickStep, wireStep, at |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/arcade-cabinet/parts.mjs` | S, makeParts, stickUpper, switchesClosed, rot, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/kit/audit.mjs` | slab |

## Entry Points

- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/arcade-cabinet/arcade-cabinet-light.html#script:161::saddleOf`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/arcade-cabinet/arcade-cabinet.html#script:161::stickLower`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/arcade-cabinet/parts.mjs::stickLower`

## Connected Communities

- **anatomy/scripts +15 dirs** (43 cross-edges)
- **examples/arcade-cabinet · pathOf** (5 cross-edges)
- **examples/arcade-cabinet · escape · arcade-cabinet-light** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-31")
explore(operation:"context", task:"understand spike-node-shim/anatomy · pathOf", format:"gcx")
relations(operation:"usages", target:{symbol:".agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/arcade-cabinet/arcade-cabinet-light.html#script:161::saddleOf"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
