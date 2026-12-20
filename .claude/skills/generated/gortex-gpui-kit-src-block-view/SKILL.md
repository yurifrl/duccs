---
name: gortex-gpui-kit-src-block-view
description: "Work in the gpui-kit/src · block_view area — 289 symbols across 8 files (98% cohesion)"
---

# gpui-kit/src · block_view

289 symbols | 8 files | 98% cohesion

## When to Use

Use this skill when working on files in:
- `.agents/plans/duck-inbox/poc/gpui-kit/src/app.rs`
- `.agents/plans/duck-inbox/poc/gpui-kit/src/data.rs`
- `.agents/plans/duck-inbox/poc/gpui-kit/src/main.rs`
- `.agents/plans/duck-inbox/poc/gpui-kit/src/panels.rs`
- `.agents/plans/duck-inbox/poc/gpui-kit/src/shell.rs`
- `.agents/plans/duck-inbox/poc/gpui-kit/src/theme.rs`
- `.agents/plans/duck-inbox/poc/gpui-kit/src/thread.rs`
- `.agents/plans/duck-inbox/poc/gpui-kit/src/ui.rs`

## Key Files

| File | Symbols |
|------|---------|
| `.agents/plans/duck-inbox/poc/gpui-kit/src/app.rs` | capture, state, scroll_by, help, cx, ... |
| `.agents/plans/duck-inbox/poc/gpui-kit/src/data.rs` | canvas, unread, Chat, msgs, explain, ... |
| `.agents/plans/duck-inbox/poc/gpui-kit/src/main.rs` | cx, bind_keys, main, window_options |
| `.agents/plans/duck-inbox/poc/gpui-kit/src/panels.rs` | chat, page, explain, chat, version, ... |
| `.agents/plans/duck-inbox/poc/gpui-kit/src/shell.rs` | chat_row, input, cx, cx, chat, ... |
| `.agents/plans/duck-inbox/poc/gpui-kit/src/theme.rs` | rule, accent, code_bg, hex, color, ... |
| `.agents/plans/duck-inbox/poc/gpui-kit/src/thread.rs` | diff_row, hidden_open, hidden_strip, cx, hidden_open, ... |
| `.agents/plans/duck-inbox/poc/gpui-kit/src/ui.rs` | avatar, micro, text, text, color, ... |

## Entry Points

- `.agents/plans/duck-inbox/poc/gpui-kit/src/thread.rs::block_view`
- `.agents/plans/duck-inbox/poc/gpui-kit/src/panels.rs::canvas`
- `.agents/plans/duck-inbox/poc/gpui-kit/src/main.rs::main`
- `.agents/plans/duck-inbox/poc/gpui-kit/src/panels.rs::files`
- `.agents/plans/duck-inbox/poc/gpui-kit/src/panels.rs::page`

## Connected Communities

- **src-tauri/src · CoreSource** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-9")
explore(operation:"context", task:"understand gpui-kit/src · block_view", format:"gcx")
relations(operation:"usages", target:{symbol:".agents/plans/duck-inbox/poc/gpui-kit/src/thread.rs::block_view"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
