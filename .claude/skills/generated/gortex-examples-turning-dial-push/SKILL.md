---
name: gortex-examples-turning-dial-push
description: "Work in the examples/turning-dial · push area — 801 symbols across 6 files (99% cohesion)"
---

# examples/turning-dial · push

801 symbols | 6 files | 99% cohesion

## When to Use

Use this skill when working on files in:
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/turning-dial/live.js`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/turning-dial/stress.mjs`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/turning-dial/turning-dial-light.html`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/turning-dial/turning-dial-verify-light.html`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/turning-dial/turning-dial.html`
- `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/turning-dial/turning-stress-light.html`

## Key Files

| File | Symbols |
|------|---------|
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/turning-dial/live.js` | writeSparks, project |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/turning-dial/stress.mjs` | sweep.at, clips.at, follow, poses |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/turning-dial/turning-dial-light.html` | t3Sides, unitOf, less, draw, t3TangentAlong, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/turning-dial/turning-dial-verify-light.html` | glLayer, t3MaterialCss, t3Broken, t3Path, project, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/turning-dial/turning-dial.html` | tick, t3Geo, controller.orderIndex, push, t3Support, ... |
| `.agents/plans/duck-inbox/poc/spike-node-shim/anatomy/examples/turning-dial/turning-stress-light.html` | t3RibLines, offset, t3At, hold, band, ... |

## Connected Communities

- **examples/turning-dial · t3Roles · turning-stress-light** (1 cross-edges)
- **examples/turning-dial · controller.onFrame · turning-dial** (1 cross-edges)
- **examples/turning-dial +2 dirs** (1 cross-edges)
- **examples/turning-dial · t3Roles · turning-dial** (1 cross-edges)
- **examples/turning-dial · t3Roles · turning-dial-verify-light** (1 cross-edges)
- **examples/turning-dial · controller.onFrame · turning-dial-verify-light** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-122")
explore(operation:"context", task:"understand examples/turning-dial · push", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
