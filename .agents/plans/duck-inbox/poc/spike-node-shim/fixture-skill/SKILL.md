---
name: fixture-skill
description: Spike fixture. Builds a standalone HTML page with an inline SVG from Node built-ins only. Run with `node build.mjs`.
---

# Fixture skill

Proves that a skill shipping a Node build script runs when `node` is a Bun shim.

Run:

```sh
node build.mjs
```

Writes `index.html` next to `build.mjs`. It exercises `node:fs`, `node:path`,
`node:url`, `node:crypto`, `node:zlib`, `node:child_process`,
`node:worker_threads` and `node:http`.
