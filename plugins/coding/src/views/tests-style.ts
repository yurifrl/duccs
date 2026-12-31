export const testsStyle = `
.coding-panel:has(> .coding-tests) { padding:0 10px 10px; scroll-padding-top:44px }
.coding-tests { color:var(--duck-ink) }
.coding-tests-bar, .coding-tests header, .coding-test-actions {
  display:flex; align-items:center; gap:6px; flex-wrap:wrap
}
.coding-tests-bar {
  position:sticky; top:0; z-index:1; padding:6px 0;
  background:var(--duck-paper); box-shadow:0 1px var(--duck-line)
}
.coding-tests strong { font-size:13px }
.coding-tests-bar strong { margin-right:auto; white-space:nowrap }
.coding-tests-bar code { color:var(--duck-muted); max-width:48%; margin-right:4px }
.coding-tests-bar code, .coding-tests header code:last-of-type {
  min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:pre
}
.coding-tests-bar button { background:none; min-height:26px; line-height:18px; font-weight:600 }
.coding-tests button.coding-test-run {
  background:var(--coding-action); color:var(--coding-actionText); border-color:transparent
}
.coding-tests button.coding-test-run:hover:not(:disabled) {
  color:var(--coding-actionText); background:var(--coding-action); filter:brightness(1.08)
}
.coding-test-list:not(:empty) { border:1px solid var(--duck-line); border-radius:7px; overflow:clip }
.coding-test-list article + article { border-top:1px solid var(--duck-line) }
.coding-tests header {
  min-height:32px; box-sizing:border-box; gap:4px 12px; padding:3px 10px;
  background:color-mix(in srgb,var(--duck-card) 52%,var(--duck-paper))
}
.coding-tests header code { color:var(--duck-muted) }
.coding-tests header code:first-child { min-width:60px; font-weight:600 }
.coding-tests header code:last-of-type { flex:1 }
.coding-tests :is([data-state=failed],[data-state=error]) header code:first-child { color:var(--duck-dangerFg) }
.coding-tests [data-state=passed] header code:first-child { color:var(--duck-duck) }
.coding-tests [data-state=stale] header code:first-child { color:var(--duck-warnFg) }
.coding-test-actions { margin-left:auto; gap:4px }
.coding-test-actions button { padding:1px 6px; line-height:20px; background:none; color:var(--duck-slate) }
.coding-test-list p { padding-inline:10px }
.coding-comparison {
  width:100%; table-layout:fixed; text-align:left; margin:10px 0 20px; box-sizing:border-box;
  font:inherit; line-height:1.6; color:inherit;
  padding:0 8px; border-collapse:separate; border-spacing:10px 0
}
.coding-comparison :is(th,td) { padding:3px 0; font-weight:500; vertical-align:top; text-align:left }
.coding-comparison thead th { border-bottom:1px solid var(--duck-line); color:var(--duck-muted); font-weight:400 }
.coding-comparison thead th:first-child { width:21% }
.coding-comparison td code { display:block; max-height:9em; overflow:auto; font-weight:600; white-space:break-spaces }
.coding-comparison td span { color:var(--duck-muted) }
.coding-case-editor {
  display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px 12px; align-items:start;
  padding:8px 12px; border-bottom:1px solid var(--duck-line)
}
.coding-tests .coding-case-editor label { display:grid; min-width:0; gap:2px; color:var(--duck-slate) }
.coding-tests .coding-case-editor label.coding-empty-argument { display:flex; margin-top:4px; gap:6px }
.coding-tests .coding-case-editor :is(input:not([type=checkbox]),textarea) { width:100%; min-width:0; margin:0; color:var(--duck-ink) }
.coding-tests .coding-case-editor textarea { font-family:var(--duck-font-mono) }
.coding-case-editor button { justify-self:end }
.coding-tests :is(button,input,textarea):focus-visible { outline:2px solid var(--duck-accent); outline-offset:1px }
@media (hover:hover) and (pointer:fine) {
  .coding-test-list :is([data-state=passed],[data-state=failed]):not(:hover,:focus-within) .coding-test-actions {
    opacity:0
  }
}
@container (max-width:420px) {
  .coding-tests strong { font-size:12px }
  .coding-tests-bar code { max-width:100% }
  .coding-comparison { padding:0 2px; border-spacing:6px 0; margin:6px 0 10px }
  .coding-comparison thead th:first-child { width:54px }
  .coding-tests header { gap:2px 8px; padding-inline:6px }
  .coding-tests header code:last-of-type:not(:empty) { flex-basis:100%; order:1 }
  .coding-case-editor { grid-template-columns:minmax(0,1fr) }
}
`
