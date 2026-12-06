import { applySpecPatch, parseSpecStreamLine, validateSpec } from "@json-render/core";
import { jsonRenderSpec, openuiPatch, openuiProgram } from "../src/fixtures";
import { catalog } from "../src/json-render";
import { mergeStatements, parseProgram, renderOpenUI } from "../src/openui";
import { renderJsonRender } from "../src/json-render";

console.log("=== 3a json-render: patch an existing spec ===");
const spec = structuredClone(jsonRenderSpec);

const line = '{"op":"replace","path":"/elements/stats/props/items/0/value","value":"38 ms"}';
const op = parseSpecStreamLine(line);
console.log("parseSpecStreamLine →", JSON.stringify(op));

// applySpecPatch mutates in place and returns the same object
const patched = applySpecPatch(spec, op!);
const structural = validateSpec(patched);
const props = catalog.validate(patched);
console.log("validateSpec (structure) →", JSON.stringify(structural));
console.log("catalog.validate (props) →", props.success ? "ok" : JSON.stringify(props.error?.issues));
console.log("patched HTML:", renderJsonRender({ ...patched }).slice(0, 400));

console.log("\n-- batched RFC6902 ops --");
const spec2 = structuredClone(jsonRenderSpec);
for (const l of [
  '{"op":"replace","path":"/elements/code/props/lang","value":"tsx"}',
  '{"op":"add","path":"/elements/code/props/lines/2","value":"bun run typecheck"}',
]) {
  applySpecPatch(spec2, parseSpecStreamLine(l)!);
}
console.log("HTML after 2 ops:", renderJsonRender(spec2).slice(0, 400));

console.log("\n=== 3b OpenUI: merge a single re-emitted statement ===");
const merged = mergeStatements(openuiProgram, openuiPatch);
console.log("--- merged program ---");
console.log(merged);
const parsed = parseProgram(merged);
console.log("parse meta:", JSON.stringify(parsed.meta));
console.log("--- rendered ---");
console.log(renderOpenUI(merged));

console.log("\n-- merge that drops an unreferenced statement (GC) --");
const pruned = mergeStatements(
  openuiProgram + 'orphan = Code("txt", ["unused"])\n',
  'root = Card("Release 2.4", [stats, code])\n',
);
console.log(pruned);
