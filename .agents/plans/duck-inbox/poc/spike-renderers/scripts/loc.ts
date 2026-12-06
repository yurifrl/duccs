/** Count non-blank, non-comment lines per source file — adapter size evidence. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(import.meta.dir, "../src");
for (const file of readdirSync(dir).sort()) {
  const text = readFileSync(join(dir, file), "utf8");
  const code = text
    .split("\n")
    .filter((l) => l.trim() && !l.trim().startsWith("//")).length;
  console.log(`${file}\t${code} code lines\t${text.length} chars`);
}
