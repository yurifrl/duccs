export const statusStyle = `
.coding-status {
  display:flex; align-items:center; flex:1; min-width:0; height:100%; white-space:nowrap;
  color:var(--duck-muted); font:500 12px/1.4 var(--duck-font-sans); container:coding-status / inline-size
}
.coding-status > button {
  display:inline-flex; align-items:center; justify-content:center; gap:6px; flex:none;
  height:25px; box-sizing:border-box; border:1px solid transparent; border-radius:5px;
  cursor:pointer; color:inherit; background:none; font:inherit
}
.coding-status .coding-book {
  color:light-dark(#8b4b00,#ffc15c); font-weight:650; padding:0 10px;
  background:color-mix(in srgb,var(--coding-action) 8%,transparent);
  border-color:color-mix(in srgb,currentColor 44%,transparent)
}
.coding-status .coding-book:is(:hover,[aria-expanded=true]) {
  color:var(--coding-actionText); background:var(--coding-action)
}
.coding-status .coding-info { width:34px; padding:0; margin-left:8px }
.coding-status .coding-info:is(:hover,[aria-expanded=true]) { background:var(--duck-hoverRow); color:var(--duck-ink) }
.coding-status :focus-visible { outline:2px solid var(--duck-accentDark); outline-offset:1px }
.coding-state {
  display:flex; align-items:center; color:var(--duck-slate); gap:7px; padding-left:18px; height:16px;
  min-width:108px; max-width:150px; flex:none; border-left:1px solid var(--duck-line2)
}
.coding-state::before { content:""; width:6px; height:6px; flex:none; border-radius:50%; background:var(--duck-addFg) }
.coding-state[data-tone=busy]::before { background:var(--duck-dat) }
.coding-state[data-tone=warn]::before { background:var(--duck-warnFg) }
.coding-toolchain, .coding-mode, .coding-thread { margin-left:18px; font:11px/1.5 var(--duck-font-mono) }
.coding-state span, .coding-toolchain, .coding-mode { overflow:hidden; text-overflow:ellipsis }
.coding-mode, .coding-thread { flex:none }
@container coding-status (max-width:690px) {
  .coding-thread { display:none }
}
@container coding-status (max-width:600px) {
  .coding-status .coding-info { margin-left:3px; width:30px }
  .coding-state { padding-left:10px; min-width:0 }
  .coding-toolchain, .coding-mode { margin-left:12px }
}
@container coding-status (max-width:540px) {
  .coding-status .coding-book { padding:0 6px }
  .coding-book span { display:none }
}
@container coding-status (max-width:500px) {
  .coding-mode { display:none }
}
@container coding-status (max-width:420px) {
  .coding-toolchain span { display:none }
}
@container coding-status (max-width:280px) {
  .coding-toolchain { display:none }
  .coding-state { max-width:none }
}
@container coding-status (max-width:215px) {
  .coding-state span { display:none }
}

.coding-status .file-dialog {
  --popup-width:min(420px,100vw - 16px);
  position:fixed; margin:0; bottom:38px; top:auto; right:auto; width:var(--popup-width); max-width:var(--popup-width);
  left:clamp(8px,var(--coding-anchor,8px),100vw - var(--popup-width) - 8px);
  max-height:calc(100dvh - 46px); white-space:normal; overscroll-behavior:contain
}
.coding-status .file-dialog:has(.coding-lookup) { --popup-width:min(540px,100vw - 16px) }
.coding-status .file-dialog > div { padding:14px 16px 16px }
.coding-status .file-dialog header { margin-bottom:10px }
.coding-status .file-dialog h2 { font-size:15px }
.coding-details { display:grid; grid-template-columns:max-content 1fr; margin:0; gap:9px 16px }
.coding-details dt, .coding-topics small { color:var(--duck-muted); font:12px/1.5 var(--duck-font-sans) }
.coding-details dd { margin:0; font:12px/1.5 var(--duck-font-mono) }
.coding-lookup { display:flex; gap:8px }
.coding-lookup input { flex:1 }
.coding-topics {
  margin-top:12px; height:clamp(120px,100dvh - 186px,400px); overflow:auto; overscroll-behavior:contain;
  scrollbar-width:thin; padding-right:4px; border-radius:4px
}
.coding-topics article + article { padding-top:12px; margin-top:12px; border-top:1px solid var(--duck-line) }
.coding-topics h3 { display:flex; align-items:baseline; justify-content:space-between; gap:8px; margin:0 }
.coding-topics code { color:var(--duck-warnFg); font:600 13px/1.6 var(--duck-font-mono) }
.coding-status .coding-topics p { margin:5px 0 8px; color:var(--duck-slate) }
.coding-topics pre {
  margin:0; padding:9px 12px; border-radius:6px; background:var(--duck-editor); color:var(--duck-ink);
  font:12px/1.6 var(--duck-font-mono); white-space:pre-wrap; overflow-wrap:anywhere; user-select:text
}
`
