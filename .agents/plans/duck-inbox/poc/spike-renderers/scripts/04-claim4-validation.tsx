import { validateSpec } from "@json-render/core";
import type { Spec } from "@json-render/core";
import { jsonRenderSpec, openuiProgram } from "../src/fixtures";
import { catalog, renderJsonRender } from "../src/json-render";
import { parseProgram } from "../src/openui";

const show = (label: string, v: unknown) => {
  console.log(`\n--- ${label} ---`);
  console.log(typeof v === "string" ? v : JSON.stringify(v, null, 2));
};

console.log("=== valid body element ids ===");
show("json-render element keys", Object.keys(jsonRenderSpec.elements));
const ok = parseProgram(openuiProgram);
show("json-render validateSpec (structure)", validateSpec(jsonRenderSpec));
show("json-render catalog.validate (props)", catalog.validate(jsonRenderSpec).success);
show("OpenUI parse meta (valid body)", ok.meta);
show(
  "OpenUI statement names (regex over source; parser exposes no list)",
  [...openuiProgram.matchAll(/^([A-Za-z_$][\w$]*)\s*=/gm)].map((m) => m[1]),
);
show(
  "OpenUI root statementId",
  ok.root ? { statementId: ok.root.statementId, componentId: ok.root.componentId, type: ok.root.type } : null,
);

console.log("\n=== invalid bodies ===");

const unknownComponent: Spec = {
  root: "card",
  elements: { card: { type: "Bogus", props: {}, children: [] } },
};
show("json-render unknown component (structure)", validateSpec(unknownComponent));
show("json-render unknown component (props)", catalog.validate(unknownComponent).error?.issues ?? "accepted");

const missingProp: Spec = {
  root: "card",
  elements: { card: { type: "Code", props: { lang: "bash" }, children: [] } },
};
show("json-render missing required prop (props)", catalog.validate(missingProp).error?.issues ?? "accepted");

const badType: Spec = {
  root: "card",
  elements: { card: { type: "Card", props: { title: 42 }, children: [] } },
};
show("json-render wrong prop type (props)", catalog.validate(badType).error?.issues ?? "accepted");

const badShape: Spec = {
  root: "card",
  elements: { card: { type: "Stats", props: { items: "nope" }, children: [] } },
};
show("json-render bad prop shape (props)", catalog.validate(badShape).error?.issues ?? "accepted");
show(
  "json-render bad prop shape (render)",
  (() => {
    try {
      renderJsonRender(badShape);
      return "rendered without error";
    } catch (e) {
      return `render threw: ${(e as Error).message.slice(0, 160)}`;
    }
  })(),
);

show("OpenUI unknown component", parseProgram('root = Bogus("x")').meta);
show("OpenUI missing required (positional)", parseProgram("root = Card()").meta);
show("OpenUI wrong type", parseProgram("root = Card(123, [])").meta);
show("OpenUI no root", parseProgram("a = Card(\"t\", [])").meta);
