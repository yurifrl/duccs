import { jsonRenderSpec, openuiProgram } from "../src/fixtures";
import { renderJsonRender } from "../src/json-render";
import { renderOpenUI } from "../src/openui";

/** OpenUI wraps its output in two runtime divs (aria-busy + transition); strip them. */
function unwrapOpenUI(html: string): string {
  const m = /^<div aria-busy="false"[^>]*><div[^>]*>([\s\S]*)<\/div><\/div>$/.exec(html);
  return m ? m[1] : html;
}

const fromJsonRender = renderJsonRender(jsonRenderSpec);
const fromOpenUI = renderOpenUI(openuiProgram);
const openuiInner = unwrapOpenUI(fromOpenUI);

console.log("=== json-render HTML ===");
console.log(fromJsonRender);
console.log("\n=== OpenUI HTML ===");
console.log(fromOpenUI);
console.log("\n=== OpenUI wrappers present? ===", openuiInner !== fromOpenUI);
console.log(
  "=== same markup after unwrapping OpenUI runtime divs? ===",
  fromJsonRender === openuiInner,
);
console.log(
  "=== same visible text? ===",
  fromJsonRender.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() ===
    openuiInner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
);
