import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { catalog } from "../src/json-render";
import { openuiPrompt } from "../src/openui";

const out = join(import.meta.dir, "../out");
mkdirSync(out, { recursive: true });

const jr = catalog.prompt();
const ou = openuiPrompt();

writeFileSync(join(out, "prompt-json-render.txt"), jr);
writeFileSync(join(out, "prompt-openui.txt"), ou);

console.log(`json-render catalog.prompt(): ${jr.length} chars`);
console.log(`OpenUI generateSystemPrompt(): ${ou.length} chars`);
console.log("\n=== json-render prompt (first 2000) ===");
console.log(jr.slice(0, 2000));
console.log("\n=== OpenUI prompt (first 2000) ===");
console.log(ou.slice(0, 2000));
