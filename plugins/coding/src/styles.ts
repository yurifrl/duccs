import { statusStyle } from "./status-style"
import { testsStyle } from "./views/tests-style"

/** Scope styling to this loaded view. All colors and fonts follow the shell theme. */
export function installStyles(signal: AbortSignal) {
  const style = document.createElement("style")
  style.textContent = `
.coding-controls, .coding-panel, .coding-status {
  --coding-action:#ffbe55; --coding-actionText:#281b0b
}
.coding-row, .coding-controls { display:flex; align-items:center; gap:8px; min-width:0 }
.coding-controls {
  gap:4px; padding:0 7px; flex:none; min-height:40px;
  background:var(--duck-paper2); box-shadow:-8px 0 10px -10px #0005
}
.coding-controls button {
  display:inline-flex; align-items:center; justify-content:center; gap:6px; padding:0 6px;
  height:31px; font-weight:600; font-size:12px; color:var(--duck-slate)
}
.coding-controls svg { flex:none }
.coding-controls :is(.coding-check,.coding-issue,.coding-project-button) {
  border-color:var(--duck-line2); padding-inline:10px; background:var(--duck-paper)
}
.coding-controls .coding-check { color:var(--duck-duck) }
.coding-controls .coding-issue { color:var(--duck-dangerFg) }
.coding-controls :is(.coding-check,.coding-issue) { min-width:96px }
.coding-controls .coding-project-button { font-weight:650 }
.coding-controls .coding-run, .coding-controls .coding-stop {
  background:var(--coding-action); color:var(--coding-actionText); font-weight:700; padding-inline:14px; min-width:110px
}
.coding-controls .coding-stop {
  color:var(--duck-dangerFg); background:color-mix(in srgb,currentColor 12%,transparent);
  min-width:32px; padding-inline:7px
}
.coding-controls .coding-run:hover {
  color:var(--coding-actionText); background:color-mix(in srgb,var(--coding-action),white 14%)
}
.coding-controls .coding-stop:hover { color:var(--duck-dangerFg) }
.coding-controls button:focus-visible { outline:2px solid var(--duck-accentDark); outline-offset:1px }
.coding-controls kbd {
  background:#0001; font:600 10px/16px var(--duck-font-mono); border-radius:4px; padding-inline:5px
}
.coding-panel {
  box-sizing:border-box; width:100%; height:100%; min-height:0; overflow:auto; padding:10px 14px;
  background:var(--duck-paper); color:var(--duck-slate); font:12px/1.55 var(--duck-font-sans);
  overflow-wrap:anywhere; container-type:inline-size
}
.coding-row { flex-wrap:wrap; margin-bottom:6px }
.coding-panel h4 { color:var(--duck-muted); font-size:11px; text-transform:uppercase; letter-spacing:.055em; margin:8px 0 4px }
.coding-panel :where(input, button, select, textarea) {
  border-radius:5px; border:1px solid var(--duck-line); background:var(--duck-card); color:inherit;
  font:inherit; padding:3px 8px; box-sizing:border-box; max-width:100%
}
.coding-panel :is(label, button) { display:inline-flex; align-items:center; gap:5px }
.coding-panel :is(button, summary, select) { cursor:pointer }
.coding-panel button:disabled { opacity:.53; cursor:default }
.coding-panel button:hover:not(:disabled), .coding-panel [aria-pressed=true] { background:var(--duck-accentSoft); color:var(--duck-ink) }
.coding-panel button.accent { background:var(--duck-accent); color:white }
.coding-panel :is(pre,code), .coding-tip { font:12px/1.6 var(--duck-font-mono); white-space:pre-wrap; overflow-wrap:anywhere }
.coding-panel pre, .coding-tip {
  padding:6px 10px; margin:6px 0; border-radius:5px; max-width:100%; background:var(--duck-editor); color:var(--duck-ink)
}
.coding-tip { max-width:min(500px,80vw); max-height:240px; overflow:auto }
.coding-panel input[type=checkbox] { margin:0; accent-color:var(--duck-accent) }
.coding-panel input[type=number] { width:72px }
.coding-panel input[type=file] { width:186px }
.coding-panel textarea { display:block; width:100%; margin-bottom:8px; resize:vertical }
.coding-panel p { margin:6px 0; color:var(--duck-muted) }
.coding-panel small { font-size:11px; color:var(--duck-muted) }
.coding-panel .status { color:var(--duck-duck) }
.coding-panel .hint { color:var(--duck-warnFg) }
.coding-panel .issue { color:var(--duck-dangerFg) }
.coding-panel details { padding-top:5px }
.coding-panel summary { color:var(--duck-accentDark) }
.coding-inputs { display:flex; flex-wrap:wrap; gap:4px 16px; padding-block:5px 9px }
.coding-start { display:grid; gap:4px; justify-items:start; padding:3px }
.coding-start .coding-row { margin-top:7px }
.coding-list { display:flex; flex-direction:column; gap:2px; align-items:stretch }
.coding-list button { text-align:left; border:none; background:none; gap:9px; flex-wrap:wrap }
.coding-columns { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.2fr); gap:10px }
.coding-locals .coding-locals { padding-left:14px; border-left:1px solid var(--duck-line) }
.coding-bytes > div {
  display:grid; grid-template-columns:9ch 48ch minmax(0,1fr); gap:12px; align-items:baseline;
  font:12px/1.6 var(--duck-font-mono)
}
.coding-bytes > div code:first-child { white-space:nowrap }
.coding-heap > code, .coding-sites summary code { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:1 }
.coding-import {
  position:relative; overflow:hidden; margin-left:auto; border-radius:5px; border:1px solid var(--duck-line);
  padding:3px 8px; background:var(--duck-card)
}
.coding-import:focus-within { outline:2px solid var(--duck-accent); outline-offset:2px }
.coding-panel .coding-import input { opacity:0; position:absolute; inset:0; width:100%; height:100%; cursor:pointer }
.coding-panel .coding-sites details { padding:0 }
.coding-sites summary { color:var(--duck-slate); flex-wrap:nowrap; margin:0; padding:2px 0 }
.coding-sites summary::before { content:"▸"; color:var(--duck-accentDark) }
.coding-sites details[open] summary::before { content:"▾" }
.coding-sites ol { margin:0 0 6px; padding-left:3em }
.coding-metric strong { color:var(--duck-ink) }
.coding-metric small { margin-left:auto }
.coding-chart { display:flex; height:62px; margin:6px 0 4px; overflow:auto }
.coding-chart button { display:flex; align-items:end; min-width:8px; flex:1; padding:0 1px; background:none; border:0 }
.coding-chart button span { width:100%; background:var(--duck-dat); opacity:.65; border-radius:2px 2px 0 0 }
.coding-chart button[aria-pressed=true] span { opacity:1; background:var(--duck-accentDark) }
.coding-chart button:focus-visible { outline-offset:-2px }
@container (max-width:420px) {
  .coding-columns { grid-template-columns:1fr }
}
@container (max-width:570px) {
  .coding-bytes > div { grid-template-columns:9ch minmax(0,1fr) minmax(4ch,16ch); gap:6px }
}
@container (max-width:890px) {
  .coding-controls { gap:2px; padding-inline:4px }
  .coding-controls button { padding-inline:5px }
  .coding-controls kbd { display:none }
  .coding-controls .coding-run { min-width:72px }
}
@container (max-width:690px) {
  .coding-controls :is(.coding-check,.coding-issue) { min-width:auto }
  .coding-controls :is(.coding-check,.coding-issue) span { display:none }
  .coding-controls .coding-comment { display:none }
}
@container (max-width:550px) {
  .coding-controls :is(.coding-project-button:has(svg),.coding-showTests) { display:none }
  .coding-controls .coding-run { min-width:auto; padding-inline:8px }
}
@container (max-width:425px) {
  .coding-controls .coding-run span, .coding-controls .coding-stop span { display:none }
  .coding-controls button, .coding-controls .coding-run { padding-inline:4px }
}
@container (max-width:390px) {
  .coding-controls { padding:2px; min-height:34px; gap:1px }
  .coding-controls svg { width:15px; height:15px }
}
${statusStyle}
${testsStyle}
`
  document.head.append(style)
  signal.addEventListener("abort", () => style.remove(), { once: true })
}
