#!/usr/bin/env bun
/**
 * Builds compare.html — a single self-contained page comparing the same
 * duck screen as printed by five builds, plus the mock they all read:
 *
 *   ink        120x40 frames from poc/ink/scripts/frames.tsx (ANSI, SGR)
 *   opentui    120x40 spans from poc/open-tui/scripts/frames.ts (JSON)
 *   ratatui    120x40 spans from poc/ratatui (cargo run -- --state all)
 *   gpui       window captures from poc/gpui-kit (PNG, 1350x900)
 *   mock       JPEG stills of .agents/plans/duck-inbox/mock.html (1400x933)
 *
 * Captures live in /tmp/duckcaps (override with DUCKCAPS_DIR):
 *   ink/*.ansi  ot/*.json  ratatui/*.json  gpui/*.png  html/*.jpg
 *
 * Regenerate captures, then:  bun build-compare.ts
 */
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const CAPS = process.env.DUCKCAPS_DIR ?? "/tmp/duckcaps";
const OUT = new URL("compare.html", import.meta.url);

/* ---------------- model ---------------- */

type Style = { fg?: [number, number, number]; bg?: [number, number, number]; bold?: boolean; dim?: boolean; italic?: boolean; underline?: boolean };
type Span = { t: string; s: Style };

const COLS = 120;
const ROWS = 40;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function styleAttr(s: Style): string {
  const parts: string[] = [];
  if (s.fg) parts.push(`color:rgb(${s.fg[0]},${s.fg[1]},${s.fg[2]})`);
  if (s.bg) parts.push(`background:rgb(${s.bg[0]},${s.bg[1]},${s.bg[2]})`);
  if (s.bold) parts.push("font-weight:700");
  if (s.italic) parts.push("font-style:italic");
  if (s.underline) parts.push("text-decoration:underline");
  if (s.dim) parts.push("opacity:.68");
  return parts.join(";");
}

function spansHtml(spans: Span[]): string {
  let out = "";
  for (const sp of spans) {
    if (!sp.t) continue;
    const st = styleAttr(sp.s);
    out += st ? `<span style="${st}">${esc(sp.t)}</span>` : esc(sp.t);
  }
  return out;
}

function frameHtml(lines: Span[][], label: string): string {
  const tally = new Map<string, number>();
  for (const line of lines) {
    for (const sp of line) {
      if (!sp.s.bg) continue;
      const key = `${sp.s.bg[0]},${sp.s.bg[1]},${sp.s.bg[2]}`;
      tally.set(key, (tally.get(key) ?? 0) + 1);
    }
  }
  let paper = "247,245,239";
  let best = 0;
  for (const [key, count] of tally) {
    if (count > best) {
      best = count;
      paper = key;
    }
  }
  const body = lines
    .slice(0, ROWS)
    .map((l) => `<div class="ln">${spansHtml(l) || "&nbsp;"}</div>`)
    .join("");
  return `<div class="frame" role="img" aria-label="${esc(label)}, terminal print ${COLS} by ${ROWS}"><div class="term" style="background:rgb(${paper})">${body}</div></div>`;
}

/* ---------------- ink: ANSI -> spans ---------------- */

function parseAnsi(raw: string): Span[][] {
  const lines: Span[][] = [];
  let spans: Span[] = [];
  let style: Style = {};
  let text = "";

  const flushText = () => {
    if (text) {
      spans.push({ t: text, s: { ...style } });
      text = "";
    }
  };
  const newline = () => {
    flushText();
    lines.push(spans);
    spans = [];
  };

  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === "\x1b" && raw[i + 1] === "[") {
      const end = raw.indexOf("m", i);
      if (end === -1) break;
      const params = raw.slice(i + 2, end);
      applySgr(params, style);
      i = end + 1;
      continue;
    }
    if (ch === "\n") {
      newline();
      i += 1;
      continue;
    }
    if (ch === "\r") {
      i += 1;
      continue;
    }
    text += ch;
    i += 1;
  }
  if (text || spans.length) newline();

  // pad / clamp to the exact terminal box
  const fixed = lines.slice(0, ROWS);
  while (fixed.length < ROWS) fixed.push([]);
  for (const line of fixed) {
    let w = line.reduce((n, s) => n + [...s.t].length, 0);
    if (w > COLS) {
      let cut = 0;
      const kept: Span[] = [];
      for (const s of line) {
        const chars = [...s.t];
        if (cut + chars.length <= COLS) {
          kept.push(s);
          cut += chars.length;
        } else {
          const take = COLS - cut;
          if (take > 0) kept.push({ t: chars.slice(0, take).join(""), s: s.s });
          cut = COLS;
          break;
        }
      }
      line.length = 0;
      line.push(...kept);
      w = COLS;
    }
    if (w < COLS) line.push({ t: " ".repeat(COLS - w), s: {} });
  }
  return fixed;
}

function applySgr(params: string, style: Style): void {
  const p = (params || "0").split(";").map((x) => (x === "" ? 0 : Number(x)));
  for (let i = 0; i < p.length; i += 1) {
    const n = p[i];
    if (n === 0) {
      for (const k of Object.keys(style)) delete style[k as keyof Style];
    } else if (n === 1) style.bold = true;
    else if (n === 2) style.dim = true;
    else if (n === 3) style.italic = true;
    else if (n === 4) style.underline = true;
    else if (n === 22) {
      delete style.bold;
      delete style.dim;
    } else if (n === 23) delete style.italic;
    else if (n === 24) delete style.underline;
    else if (n === 39) delete style.fg;
    else if (n === 49) delete style.bg;
    else if (n === 38 || n === 48) {
      const mode = p[i + 1];
      if (mode === 2) {
        const c: [number, number, number] = [p[i + 2] ?? 0, p[i + 3] ?? 0, p[i + 4] ?? 0];
        if (n === 38) style.fg = c;
        else style.bg = c;
        i += 4;
      } else if (mode === 5) {
        i += 2; // 256-color not emitted by the ink capture; skip safely
      }
    }
  }
}

/* ---------------- opentui: span JSON ---------------- */

type OtSpan = { t: string; f: [number, number, number, number]; b: [number, number, number, number]; a?: number };
type OtFrame = { cols: number; rows: number; lines: OtSpan[][] };

const ATTR = { BOLD: 1, DIM: 2, ITALIC: 4, UNDERLINE: 8 } as const;

function otLines(frame: OtFrame): Span[][] {
  const lines = frame.lines.slice(0, ROWS).map((line) =>
    line.map((sp): Span => {
      const a = sp.a ?? 0;
      const s: Style = {};
      // alpha 0 means "terminal default" — leave it to the page palette
      if (sp.f[3] > 0) s.fg = [sp.f[0], sp.f[1], sp.f[2]];
      if (sp.b[3] > 0) s.bg = [sp.b[0], sp.b[1], sp.b[2]];
      if (a & ATTR.BOLD) s.bold = true;
      if (a & ATTR.DIM) s.dim = true;
      if (a & ATTR.ITALIC) s.italic = true;
      if (a & ATTR.UNDERLINE) s.underline = true;
      return { t: sp.t, s };
    }),
  );
  while (lines.length < ROWS) lines.push([]);
  return lines;
}

/* ---------------- captures ---------------- */

const inkCache = new Map<string, Span[][]>();
function ink(key: string): Span[][] {
  const hit = inkCache.get(key);
  if (hit) return hit;
  const lines = parseAnsi(readFileSync(join(CAPS, "ink", `${key}.ansi`), "utf8"));
  inkCache.set(key, lines);
  return lines;
}

function spanSource(dir: string): (key: string) => Span[][] {
  const cache = new Map<string, Span[][]>();
  return (key) => {
    const hit = cache.get(key);
    if (hit) return hit;
    const raw = JSON.parse(readFileSync(join(CAPS, dir, `${key}.json`), "utf8")) as OtFrame;
    const lines = otLines(raw);
    cache.set(key, lines);
    return lines;
  };
}

const ot = spanSource("ot");
const rat = spanSource("ratatui");

const imgCache = new Map<string, string>();
function imgUri(rel: string): string {
  const hit = imgCache.get(rel);
  if (hit) return hit;
  const b64 = readFileSync(join(CAPS, rel)).toString("base64");
  const mime = rel.endsWith(".png") ? "png" : "jpeg";
  const uri = `data:image/${mime};base64,${b64}`;
  imgCache.set(rel, uri);
  return uri;
}

/* ---------------- surfaces ---------------- */

type TermKind = "ink" | "ot" | "rat";
type ShotKind = "gpui" | "tauri" | "mock";
type Surface = { kind: TermKind | ShotKind; key: string; label: string; meta: string };
type Case = { n: string; title: string; deck: string; terminals: Surface[]; native: { picks: Surface[]; ref: Surface } };

const DEFAULT_TERM: TermKind = "rat";

function stacks(key: string): Surface[] {
  return [
    { kind: "ink", key, label: "Ink", meta: "ink 6 · react 19" },
    { kind: "ot", key, label: "OpenTUI", meta: "@opentui/core 0.9.9" },
    { kind: "rat", key, label: "Ratatui", meta: "ratatui 0.29 · stable rust" },
  ];
}

const shot = (kind: ShotKind, key: string, label: string, meta: string): Surface => ({ kind, key, label, meta });
const gpui = (claim: string) => shot("gpui", claim, "GPUI", "gpui-kit 0.12 · 1350×900");
const tauri = (claim: string) => shot("tauri", claim, "Tauri", "tauri 2 · solid · tailwind");
const mock = (claim: string) => shot("mock", claim, "HTML mock", "single file · 1280×853");

function surfaceUi(s: Surface): string {
  if (s.kind === "gpui" || s.kind === "tauri" || s.kind === "mock") {
    const rel =
      s.kind === "gpui" ? `gpui/${s.key}.png` : s.kind === "tauri" ? `tauri/${s.key}.png` : `html/${s.key}.jpg`;
    const what =
      s.kind === "gpui" ? "GPUI window capture" : s.kind === "tauri" ? "Tauri window capture" : "HTML reference still";
    return `<figure class="shot" data-shot="${s.kind}"><img src="${imgUri(rel)}" alt="${esc(`${s.label} — ${what}, ${s.key}`)}" loading="eager" decoding="async"></figure>`;
  }
  const lines = s.kind === "ink" ? ink(s.key) : s.kind === "ot" ? ot(s.key) : rat(s.key);
  return frameHtml(lines, s.label);
}

const CASES: Case[] = [
  {
    n: "01",
    title: "Thread — top",
    deck: "First paint of #one-pass: rail, chat list, the eight-message thread, composer. Three terminals print it on a 120×40 grid; the native windows and the HTML page carry the same view under one wipe.",
    terminals: stacks("thread-top"),
    native: { picks: [gpui("thread-top"), tauri("thread-top")], ref: mock("thread-top") },
  },
  {
    n: "02",
    title: "Thread — bottom",
    deck: "Scrolled to the end: the guard edit, the hidden strip, <code>/files</code> watching 2. Ink: G. OpenTUI: shift+G. Ratatui clamps to the last line. The wipe compares the native window and the mock at the same scroll.",
    terminals: stacks("thread-bottom"),
    native: { picks: [gpui("thread-bottom"), tauri("thread-bottom")], ref: mock("thread-bottom") },
  },
  {
    n: "03",
    title: "Canvas",
    deck: "The duck-owned canvas: the idea, the shape, the code, and what the alternative quietly costs — one page in every print; the mock adds its component strip.",
    terminals: stacks("canvas"),
    native: { picks: [gpui("canvas"), tauri("canvas")], ref: mock("canvas") },
  },
  {
    n: "04",
    title: "Messages catalog",
    deck: "One message per block type — video, deck, image, table, diagram, code — the vocabulary a duck answers with, all in one room.",
    terminals: stacks("catalog"),
    native: { picks: [gpui("catalog"), tauri("catalog")], ref: mock("catalog") },
  },
  {
    n: "05",
    title: "Page tab",
    deck: "The HTML Duck’s page: hero, method and path, params table, response block, rate note. Generated page content, printed natively.",
    terminals: stacks("page"),
    native: { picks: [gpui("page"), tauri("page")], ref: mock("page") },
  },
];

function termBlock(c: Case): string {
  const radios = c.terminals
    .map((s) => {
      const id = `t-${c.n}-${s.kind}`;
      const checked = s.kind === DEFAULT_TERM ? " checked" : "";
      return `<input type="radio" name="t-${c.n}" id="${id}"${checked}><label for="${id}">${esc(s.label)}<em>${esc(s.meta)}</em></label>`;
    })
    .join("");
  const frames = c.terminals
    .map((s) => `<div class="t-frame${s.kind === DEFAULT_TERM ? " is-default" : ""}">${surfaceUi(s)}</div>`)
    .join("\n");
  return `<div class="t-pick" role="group" aria-label="terminal print">${radios}</div>
<div class="t-frames">${frames}</div>`;
}

function nativeBlock(c: Case): string {
  const { picks, ref } = c.native;
  const radios = picks
    .map((s, i) => {
      const id = `n-${c.n}-${s.kind}`;
      const checked = i === 0 ? " checked" : "";
      return `<input type="radio" name="n-${c.n}" id="${id}"${checked}><label for="${id}">${esc(s.label)}<em>${esc(s.meta)}</em></label>`;
    })
    .join("");
  const layers = picks
    .map((s, i) => `<div class="n-a${i === 0 ? " is-default" : ""}">${surfaceUi(s)}</div>`)
    .join("\n");
  return `<div class="t-pick n-pick" role="group" aria-label="native window">${radios}</div>
<div class="wipe-legend"><span class="w-chip w-chip-b">${esc(ref.label)} <em>${esc(ref.meta)}</em></span></div>
<div class="wipe" style="--pos:50%" data-label-a="${esc(picks[0].label)}" data-label-b="${esc(ref.label)}">
${layers}
  <div class="w-b" aria-hidden="true">${surfaceUi(ref)}</div>
  <div class="w-line" aria-hidden="true"><span class="w-knob">⇆</span></div>
  <input class="w-range" type="range" min="0" max="100" value="50" step="1"
         aria-label="Compare the native window and the HTML mock: drag to reveal each print">
</div>
<p class="w-hint">drag the handle — or focus it and use ← →</p>`;
}

const caseHtml = CASES.map((c) => `<section class="case" id="case-${c.n}">
  <header class="case-head">
    <p class="cnum">${c.n}</p>
    <div class="chead-txt">
      <h2>${esc(c.title)}</h2>
      <p class="cdeck">${c.deck}</p>
    </div>
    <p class="cmode">terminals · native</p>
  </header>
  <div class="block-h"><span>terminal · 120×40</span><span>one stack at a time — switch the print</span></div>
  ${termBlock(c)}
  <div class="block-h"><span>native · window captures</span><span>GPUI / Tauri ↔ HTML mock</span></div>
  ${nativeBlock(c)}
</section>`).join("\n");

/* ---------------- page ---------------- */

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>duck — one inbox, six prints</title>
<style>
  :root{
    --paper:#f7f3ea; --card:#fdfaf2; --ink:#1c1915; --muted:#5d5648; --faint:#8b8374;
    --line:#ddd5c4; --line-2:#c4b9a3; --accent:#2e6a4e; --accent-dark:#245741; --accent-soft:#e7efe9;
    --serif:ui-serif,"Iowan Old Style","Palatino Linotype",Palatino,Georgia,"Times New Roman",serif;
    --mono:ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,monospace;
    color-scheme:light;
  }
  *{box-sizing:border-box}
  html,body{margin:0}
  body{
    background:var(--paper); color:var(--ink);
    font:15px/1.62 var(--serif);
    -webkit-font-smoothing:antialiased;
  }
  ::selection{background:var(--accent-soft);color:var(--accent-dark)}
  .wrap{max-width:1180px;margin:0 auto;padding:34px 28px 90px}

  /* ---------- header ---------- */
  .topline{display:flex;justify-content:space-between;gap:16px;font:600 9.5px/1 var(--mono);letter-spacing:.16em;text-transform:uppercase;color:var(--faint);padding-bottom:12px;border-bottom:1px solid var(--line)}
  .topline b{color:var(--ink);font-weight:600}
  h1{margin:34px 0 0;font:400 clamp(38px,5.4vw,58px)/1.02 var(--serif);letter-spacing:-.02em;max-width:15ch}
  h1 em{font-style:italic;color:var(--accent)}
  .deck{max-width:60ch;margin:16px 0 0;font-size:16px;line-height:1.6;color:var(--muted)}
  .deck code{font:600 12.5px/1 var(--mono);color:var(--accent-dark);background:var(--accent-soft);border-radius:4px;padding:1px 5px}

  .surfaces{display:grid;grid-template-columns:repeat(6,1fr);margin:30px 0 0;border:1px solid var(--line-2);border-radius:12px;overflow:hidden;background:var(--card)}
  .surf{padding:13px 14px 14px;border-left:1px solid var(--line)}
  .surf:first-child{border-left:0}
  .surf p{margin:0}
  .surf .s-k{font:600 8.5px/1 var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--faint)}
  .surf .s-t{margin-top:7px;font:400 18px/1.15 var(--serif);letter-spacing:-.01em}
  .surf .s-m{margin-top:6px;font:500 9px/1.5 var(--mono);color:var(--muted)}
  .surf .s-dot{display:inline-block;width:6px;height:6px;border-radius:50%;margin-right:6px;vertical-align:1px}
  .s-ink .s-dot{background:#8a5a2b}.s-ot .s-dot{background:#3f5d75}.s-rat .s-dot{background:#6b4f8a}.s-tauri .s-dot{background:#a8562f}.s-gpui .s-dot{background:var(--accent)}.s-mock .s-dot{background:var(--faint)}

  .method{display:flex;gap:14px;align-items:flex-start;margin:14px 0 0;padding:12px 2px 0;font:500 10px/1.6 var(--mono);color:var(--faint)}
  .method b{color:var(--muted);font-weight:600}
  .method .m-i{flex:1}

  /* ---------- case ---------- */
  .case{margin:58px 0 0;padding-top:26px;border-top:1px solid var(--line-2)}
  .case-head{display:grid;grid-template-columns:64px minmax(0,1fr) auto;gap:18px;align-items:start}
  .cnum{margin:2px 0 0;font:italic 400 30px/1 var(--serif);color:var(--accent);letter-spacing:-.02em}
  .chead-txt h2{margin:0;font:400 25px/1.15 var(--serif);letter-spacing:-.012em}
  .cdeck{max-width:74ch;margin:7px 0 0;font-size:14px;line-height:1.62;color:var(--muted)}
  .cmode{margin:4px 0 0;font:600 8.5px/1 var(--mono);letter-spacing:.13em;text-transform:uppercase;color:var(--faint);white-space:nowrap;border:1px solid var(--line);border-radius:999px;padding:6px 9px}

  /* ---------- terminal frame ---------- */
  .frame{position:relative;width:100%;overflow:hidden;border:1px solid var(--line-2);border-radius:10px;background:var(--paper);container-type:inline-size}
  .frame .term{font-family:var(--mono);font-size:8px;font-size:calc(100cqw / 72);line-height:1.2;font-variant-ligatures:none;white-space:pre;color:var(--ink);letter-spacing:0}
  .frame .ln{height:1.2em;overflow:hidden}

  .shot{margin:0;aspect-ratio:3/2;border:1px solid var(--line-2);border-radius:10px;overflow:hidden;background:var(--card)}
  .shot img{display:block;width:100%;height:100%;object-fit:cover}

  /* ---------- wipe ---------- */
  .wipe{position:relative;aspect-ratio:3/2;border-radius:10px;overflow:hidden;isolation:isolate;--pos:50%}
  .wipe .w-a,.wipe .w-b{position:absolute;inset:0}
  .wipe .w-b{clip-path:inset(0 0 0 var(--pos))}
  .wipe .frame,.wipe .shot{height:100%;aspect-ratio:auto}
  .wipe .n-a{position:absolute;inset:0;display:none}
  .wipe .n-a.is-default{display:block}
  .n-pick{margin:0 0 9px}
  .n-pick:has(input:checked) ~ .wipe .n-a{display:none}
  .n-pick:has(input:nth-of-type(1):checked) ~ .wipe .n-a:nth-of-type(1){display:block}
  .n-pick:has(input:nth-of-type(2):checked) ~ .wipe .n-a:nth-of-type(2){display:block}
  .wipe-legend{display:flex;align-items:center;gap:9px;margin:0 0 8px}
  .w-chip{display:inline-flex;align-items:baseline;gap:7px;padding:4px 8px;border-radius:6px;background:color-mix(in srgb,var(--paper) 92%,transparent);border:1px solid var(--line-2);font:600 8.5px/1 var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
  .w-chip em{font:500 8.5px/1 var(--mono);font-style:normal;letter-spacing:.01em;text-transform:none;color:var(--faint)}
  .w-chip-b{margin-left:auto;color:var(--accent-dark);border-color:#bcd2c3;background:color-mix(in srgb,var(--accent-soft) 92%,transparent)}
  .w-line{position:absolute;top:0;bottom:0;left:var(--pos);width:2px;margin-left:-1px;background:var(--accent);z-index:4;pointer-events:none;box-shadow:0 0 0 1px rgba(46,106,78,.12)}
  .w-knob{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:var(--paper);border:1px solid var(--accent);color:var(--accent-dark);font:600 14px/1 var(--mono);box-shadow:0 2px 8px rgba(28,25,21,.14)}
  .w-range{position:absolute;inset:0;z-index:5;width:100%;height:100%;margin:0;opacity:0;cursor:ew-resize;-webkit-appearance:none;appearance:none;background:transparent}
  .w-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:44px;height:100%}
  .wipe:focus-within .w-knob,.wipe:hover .w-knob{border-width:2px;box-shadow:0 2px 12px rgba(28,25,21,.2)}
  .w-hint{margin:9px 0 0;font:500 9.5px/1 var(--mono);letter-spacing:.04em;color:var(--faint)}

  /* ---------- terminal picker ---------- */
  .block-h{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:24px 0 10px;font:600 8.5px/1 var(--mono);letter-spacing:.13em;text-transform:uppercase;color:var(--faint)}
  .block-h span:last-child{color:var(--muted);letter-spacing:.03em;text-transform:none;font:500 9.5px/1 var(--mono)}
  .t-pick{display:flex;gap:6px;flex-wrap:wrap}
  .t-pick input{position:absolute;opacity:0;pointer-events:none}
  .t-pick label{display:inline-flex;align-items:baseline;gap:8px;padding:6px 11px 7px;border:1px solid var(--line-2);border-radius:8px;background:var(--card);font:600 9.5px/1 var(--mono);letter-spacing:.06em;color:var(--muted);cursor:pointer;transition:background .12s,color .12s,border-color .12s}
  .t-pick label em{font:500 8.5px/1 var(--mono);font-style:normal;letter-spacing:.01em;color:var(--faint)}
  .t-pick input:checked + label{background:var(--ink);border-color:var(--ink);color:var(--paper)}
  .t-pick input:checked + label em{color:color-mix(in srgb,var(--paper) 58%,transparent)}
  .t-pick input:focus-visible + label{outline:2px solid var(--accent);outline-offset:2px}
  .t-frames{margin-top:11px}
  .t-frames>.t-frame{display:none}
  .t-frames>.t-frame.is-default{display:block}
  .t-pick:has(input:checked) + .t-frames>.t-frame{display:none}
  .t-pick:has(input:nth-of-type(1):checked) + .t-frames>.t-frame:nth-child(1){display:block}
  .t-pick:has(input:nth-of-type(2):checked) + .t-frames>.t-frame:nth-child(2){display:block}
  .t-pick:has(input:nth-of-type(3):checked) + .t-frames>.t-frame:nth-child(3){display:block}

  /* ---------- footer ---------- */
  .foot{margin:66px 0 0;padding-top:18px;border-top:1px solid var(--line);display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:26px;font:500 10.5px/1.75 var(--mono);color:var(--muted)}
  .foot h3{margin:0 0 6px;font:600 8.5px/1 var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--faint)}
  .foot p{margin:0 0 8px}
  .foot code{font:600 10px/1 var(--mono);color:var(--accent-dark);background:var(--accent-soft);border-radius:4px;padding:1px 4px}
  .foot .f-note{grid-column:1/-1;padding-top:12px;border-top:1px dashed var(--line-2);color:var(--faint)}

  @media (max-width:920px){
    .surfaces{grid-template-columns:1fr}
    .surf{border-left:0;border-top:1px solid var(--line)}
    .surf:first-child{border-top:0}
    .case-head{grid-template-columns:44px minmax(0,1fr)}
    .cmode{grid-column:2;justify-self:start;margin-top:2px}
    .block-h{flex-direction:column;gap:4px}
    .foot{grid-template-columns:1fr}
  }
</style>
</head>
<body>
<div class="wrap">

  <div class="topline"><span>duck · <b>poc prints</b></span><span>2026-12-05 · 6 builds · 5 cases</span></div>

  <h1>One inbox, <em>six prints.</em></h1>
  <p class="deck">The same screen, printed by six builds: three terminal frames on a 120×40 grid — Ink, a reworked OpenTUI, Ratatui — plus two native windows, GPUI and a Tauri + Solid + Tailwind port, over the HTML page they all reproduce. Switch the terminal stack or the native one to see each design whole; drag the handle where the native window and the mock are overlaid.</p>

  <div class="surfaces">
    <div class="surf s-ink"><p class="s-k"><span class="s-dot"></span>terminal</p><p class="s-t">Ink</p><p class="s-m">ink 6 · react 19<br>frames via ink-testing-library</p></div>
    <div class="surf s-ot"><p class="s-k"><span class="s-dot"></span>terminal</p><p class="s-t">OpenTUI</p><p class="s-m">@opentui/core 0.9.9<br>spans via createTestRenderer</p></div>
    <div class="surf s-rat"><p class="s-k"><span class="s-dot"></span>terminal</p><p class="s-t">Ratatui</p><p class="s-m">ratatui 0.29 · crossterm<br>spans from the render buffer</p></div>
    <div class="surf s-gpui"><p class="s-k"><span class="s-dot"></span>native</p><p class="s-t">GPUI</p><p class="s-m">gpui-kit 0.12 · 1350×900<br>render_to_image captures</p></div>
    <div class="surf s-tauri"><p class="s-k"><span class="s-dot"></span>native</p><p class="s-t">Tauri</p><p class="s-m">tauri 2 · solid · tailwind<br>window capture at 1280×853</p></div>
    <div class="surf s-mock"><p class="s-k"><span class="s-dot"></span>reference</p><p class="s-t">HTML mock</p><p class="s-m">single file · no scripts<br>stills at 1280×853</p></div>
  </div>

  <p class="method"><span class="m-i"><b>How these were taken:</b> the terminal prints are not screenshots. Ink emits an SGR frame parsed into spans; OpenTUI and Ratatui hand over per-cell span JSON; all three lay out at 120×40 in the same monospace box. GPUI is a 2700×1800 render of the window scene (<code>render_to_image</code>, no traffic lights or shadow); Tauri runs the same fixture in a native WKWebView at 1280×853 (capture method in <code>poc/tauri/README</code>); the mock is a Chromium still at 1280×853. Deterministic — rerun the capture scripts and this page rebuilds byte for byte.</span><span>no live terminal</span></p>

${caseHtml}

  <footer class="foot">
    <div>
      <h3>rebuild</h3>
      <p><code>poc/ink/scripts/frames.tsx</code> → ANSI frames</p>
      <p><code>poc/open-tui/scripts/frames.ts</code> → span JSON</p>
      <p><code>poc/ratatui</code> → <code>cargo run -- --state all</code></p>
      <p><code>poc/gpui-kit/capture.sh</code> → window PNGs</p>
      <p><code>poc/tauri/capture.sh</code> → window PNGs</p>
      <p><code>mock.html</code> → Chromium stills</p>
      <p><code>poc/build-compare.ts</code> → this page</p>
    </div>
    <div>
      <h3>differences worth naming</h3>
      <p>The terminal prints are translations, not transcriptions: boxed browser regions became rules, gutters and weight where a terminal has cheaper idioms.</p>
      <p>Ratatui and the GPUI window settled independently on a dark ink rail against paper — the native app idiom; Ink and the reworked OpenTUI keep the mock's pale rail. The Tauri port keeps the mock's HTML/CSS design in a native webview, so it tracks the mock closely; GPUI's dark rail is the one deliberate departure.</p>
      <p>Pointer-only surfaces — pins, reactions, the agent sheet, the marketplace, Slack threads — exist in the mock and are omitted from every print.</p>
      <p>Frames are fixtures at 120×40; the native surfaces are 1350×900 (GPUI) and 1280×853 (Tauri, mock) with their own responsive rules.</p>
    </div>
    <p class="f-note">Prints are of the same fixtures: chats, ducks, tabs, blocks and page copy come from the mocks’ own data files, not from the mock’s DOM.</p>
  </footer>

</div>

<script>
  // Each print is a fixed 120x40 grid, but the mono face's advance differs per
  // platform (~0.6em here, ~0.618em there). Fit the font so 120 columns fill
  // the frame exactly; otherwise the last columns paint outside the paper.
  const fit = (term) => {
    const line = term.querySelector(".ln");
    if (!line) return;
    const probe = document.createElement("span");
    probe.textContent = "0".repeat(120);
    probe.style.cssText = "position:absolute;left:-9999px;top:0;white-space:pre;letter-spacing:0";
    term.appendChild(probe);
    const need = probe.getBoundingClientRect().width;
    probe.remove();
    const width = line.getBoundingClientRect().width;
    if (!need || !width) return;
    const size = parseFloat(getComputedStyle(term).fontSize);
    term.style.fontSize = ((size * width) / need).toFixed(2) + "px";
  };
  const fitAll = () => document.querySelectorAll(".term").forEach(fit);
  fitAll();
  document.fonts?.ready.then(fitAll);
  addEventListener("resize", () => requestAnimationFrame(fitAll));
  // a picker switch reveals a frame that was hidden (width 0) when fitting ran
  addEventListener("change", () => requestAnimationFrame(fitAll));

  // wipe comparators: one transparent range per frame drives --pos and the
  // B layer's clip-path; the visible divider is CSS, not a second copy.
  for (const wipe of document.querySelectorAll('.wipe')) {
    const range = wipe.querySelector('.w-range');
    if (!range) continue;
    const paint = () => wipe.style.setProperty('--pos', range.value + '%');
    range.addEventListener('input', paint);
    paint();
  }
</script>
</body>
</html>
`;

writeFileSync(OUT, html);
const frames = readdirSync(join(CAPS, "ink")).length + readdirSync(join(CAPS, "ot")).length;
console.log(`compare.html  ${(html.length / 1024).toFixed(0)} KiB  from ${frames} captured frames`);
