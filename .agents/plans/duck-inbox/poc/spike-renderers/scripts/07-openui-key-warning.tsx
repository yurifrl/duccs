import type { Spec } from "@json-render/core";
import { renderJsonRender } from "../src/json-render";
import { renderOpenUI } from "../src/openui";
const one: Spec = { root: "card", elements: { card: { type: "Card", props: { title: "t" }, children: ["a"] }, a: { type: "Code", props: { lang: "bash", lines: ["x"] }, children: [] } } };
console.log("--- json-render single child ---");
console.log(renderJsonRender(one));
console.log("--- openui single child ---");
console.log(renderOpenUI('root = Card("t", [a])\na = Code("bash", ["x"])\n'));
