# Agent coding in Duccs

The [implementation plan](docs/designs/agent-coding.md) describes the work and its acceptance tests.
The [standalone browser experiments](reports/Agent%20coding%20in%20Duccs.md#browser-support-matrix) demonstrate tool support. Check off a feature when it works in Duccs.

## IDE and language tooling

- [ ] LSP integration for C, C++, Rust and Zig
- [ ] Semantic autocomplete
- [ ] Go to definition and find references
- [ ] Real-time linting and compiler diagnostics
- [ ] Problems and build output panels
- [ ] Compile and run programs
- [ ] Browser-based WebAssembly toolchains
- [ ] Build-time toolchain package manager

## Debugging and profiling

- [ ] Breakpoints and function stepping
- [ ] Call stack and thread inspector
- [ ] Variables, expressions and watches
- [ ] Memory inspector
- [ ] Heap inspector
- [ ] Allocation tracking and profiling
- [ ] Memory leak detection

## Coding with agents

- [ ] Automatic active-file awareness
- [ ] Unsaved editor context
- [ ] Automatic selection awareness
- [ ] Google Docs-style inline comments
- [ ] Agent-created highlights and discussion threads
- [ ] Proactive coding suggestions
- [ ] Agent access to LSP
- [ ] Agent access to linting and compiler errors
- [ ] Agent access to debugger state and stack traces
- [ ] Agent access to memory and allocation reports

## Layout

- [ ] Fully modular, draggable panels
- [ ] Arbitrary panel grouping and repositioning
- [ ] Persistent workspace layouts
- [ ] Plugin-provided IDE panels

## Capabilities and SDK

- [ ] Capabilities configuration redesign
- [ ] Module-owned configuration editors
- [ ] Complete removal of capability-specific settings from duck configuration
- [ ] SDK extensions for editor integrations
- [ ] SDK extensions for custom panels
- [ ] Independently configurable coding capabilities

## Existing functionality and completed design work

- [x] File editor with syntax highlighting and basic word completion
- [x] Resizable chat with left, right and bottom positioning
- [x] Manual Ask in chat with selected text
- [x] Multiple workspaces, selective watches and file permissions
- [x] Existing capability SDK and schema-based settings
- [x] Research, mockups and technical design
