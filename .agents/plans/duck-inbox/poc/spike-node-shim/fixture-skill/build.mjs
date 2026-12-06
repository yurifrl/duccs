// Fixture build: Node built-ins only. Writes index.html with an inline SVG
// next to this file. Run as `node build.mjs` (Node or the Bun shim).
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import zlib from "node:zlib";
import http from "node:http";
import { execFileSync } from "node:child_process";
import { Worker } from "node:worker_threads";

const here = path.dirname(fileURLToPath(import.meta.url));
const runtime = process.versions.bun ? `bun ${process.versions.bun}` : `node ${process.versions.node}`;
const seed = process.argv[2] ?? "fixture";

// crypto: deterministic palette and build id
const digest = crypto.createHash("sha256").update(seed).digest("hex");
const hue = parseInt(digest.slice(0, 2), 16) * (360 / 255);
const buildId = digest.slice(0, 12);

// zlib: gzip a payload, embed it as a data URI
const payload = JSON.stringify({ seed, buildId, hue: Math.round(hue) });
const gz = zlib.gzipSync(Buffer.from(payload, "utf8"));
const dataUri = `data:application/gzip;base64,${gz.toString("base64")}`;

// child_process: spawn a nested `node` from PATH (must resolve to the shim)
const nested = execFileSync("node", ["-e", "process.stdout.write(process.versions.bun ? 'nested-bun' : 'nested-node')"], {
  encoding: "utf8",
});

// http: real round-trip against a local server on an ephemeral port
function fetchParams() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ rings: 3 + (parseInt(digest.slice(2, 4), 16) % 5), tilt: parseInt(digest.slice(4, 6), 16) % 40 }));
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      http
        .get({ host: "127.0.0.1", port, path: "/" }, (res) => {
          let body = "";
          res.setEncoding("utf8");
          res.on("data", (c) => (body += c));
          res.on("end", () => server.close(() => resolve(JSON.parse(body))));
        })
        .on("error", (e) => server.close(() => reject(e)));
    });
  });
}

// worker_threads: compute one ring's rotation off the main thread
function workerRotation(ring) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL("./worker.mjs", import.meta.url), {
      workerData: { seed, ring },
    });
    w.once("message", resolve);
    w.once("error", reject);
  });
}

const { rings, tilt } = await fetchParams();
const rotations = await Promise.all(Array.from({ length: rings }, (_, i) => workerRotation(i)));

const ringSvg = rotations
  .map((deg, i) => {
    const r = 28 + i * 22;
    return `<g transform="rotate(${deg.toFixed(2)} 160 160)"><circle cx="160" cy="160" r="${r}" fill="none" stroke="hsl(${Math.round(hue)} 70% ${45 + i * 6}%)" stroke-width="3" stroke-dasharray="${4 + i * 2} ${2 + i}"/><circle cx="${160 + r}" cy="160" r="4" fill="hsl(${Math.round(hue)} 80% 60%)"/></g>`;
  })
  .join("\n    ");

const html = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>fixture-skill build ${buildId}</title>
<style>
  body { margin: 0; display: grid; place-items: center; min-height: 100vh; background: hsl(${Math.round(hue)} 18% 10%); color: hsl(${Math.round(hue)} 30% 88%); font: 14px ui-monospace, monospace; }
  figure { margin: 0; text-align: center; }
</style>
<figure>
  <svg width="320" height="320" viewBox="0 0 320 320" role="img" aria-label="ring dial">
    <rect x="1" y="1" width="318" height="318" rx="14" fill="hsl(${Math.round(hue)} 16% 14%)" stroke="hsl(${Math.round(hue)} 30% 30%)"/>
    ${ringSvg}
    <line x1="160" y1="160" x2="160" y2="40" stroke="hsl(${Math.round(hue)} 90% 70%)" stroke-width="2" transform="rotate(${tilt} 160 160)"/>
  </svg>
  <figcaption>built by ${runtime} · build ${buildId} · rings ${rings} · nested ${nested}</figcaption>
  <a href="${dataUri}" download="fixture-payload.json.gz">payload</a>
</figure>
</html>
`;

mkdirSync(here, { recursive: true });
const out = path.join(here, "index.html");
writeFileSync(out, html, "utf8");
console.log(`wrote ${out} (${html.length} bytes) via ${runtime}; nested=${nested}; rings=${rings}; gz=${gz.length}B`);
