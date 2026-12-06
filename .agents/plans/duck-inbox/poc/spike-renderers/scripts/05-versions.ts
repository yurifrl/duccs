import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  dependencies: Record<string, string>;
};

for (const name of Object.keys(pkg.dependencies).sort()) {
  const dir = join(root, "node_modules", name);
  const p = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
    version: string;
    peerDependencies?: Record<string, string>;
    peerDependenciesMeta?: Record<string, unknown>;
  };
  const peers = p.peerDependencies
    ? Object.entries(p.peerDependencies)
        .map(([k, v]) => `${k}@${v}`)
        .join(", ")
    : "(none)";
  console.log(`${name}@${p.version}  peers: ${peers}`);
}
