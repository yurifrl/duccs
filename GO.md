# Implement agent coding in Duccs

Start coding now. Build and verify the browser IDE described in [the approved design](docs/designs/agent-coding.md). Work through checkpoints A–E to completion. The design is the source of truth. Skip another EGM design review. Native Linux and macOS tools belong to phase 2.

Read AGENTS.md and the design. Check what already works on main and continue from the first unfinished checkpoint. Briefly explain what you will reuse, then implement it. Do not stop at a plan, prototype, or the first passing checkpoint.

## Start in parallel

Spawn fresh implementation subagents. Give each the design, the relevant source files, ownership of distinct files and concrete tests. Have them write and test code.

- **A** — Build the real C++ browser experiment using the pinned tool packages and the fixture in group 10. Verify the changed header, program output, LLDB/WAMR breakpoint and local value.
- **B** — Extend the existing capability SDK and migrate page settings. Each module owns its schema and editor. Each duck keeps independent settings.

Coordinate shared contracts and integrate the work yourself. Continue with C for the host, dock, agent tools and anchored comments, D for packaged C++, and E for C, Rust, Zig, memory and heap inspection. Follow the design’s dependency order and release criteria.

## Preserve the existing app

- Extend Files, CodeMirror, Chat, Pages and the shared shell in place. Keep one conversation, composer and editor. Preserve drafts, undo, live pages and icon collapse.
- Keep multiple workspaces per chat. Editing and builds must work with zero watches. Test an inactive unsaved header, duplicate filenames across workspaces and revoked duck access.
- Fetch toolchains at build time. Prove offline use. Keep unsupported actions visibly unavailable and investigate failures. Never substitute mock results for working tools.

## Prove it works

Run each checkpoint’s tests and the full verification plan. Rebuild with `bun run build:web` and verify the bundle served by the running app. Use agent-browser with dev Chrome. Have independent subagents check integration and visually compare real screenshots with [the mocks](.agents/plans/editor-mocks/) at desktop and half width. Fix differences and retest.

Send concise progress, screenshots and test evidence to the existing **Agent coding in Duccs** Plannotator Inbox thread when available. Keep working on independent tasks if blocked. Report exactly what passed, what remains unsupported and how to try the finished work.
