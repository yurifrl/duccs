#!/usr/bin/env bun
/**
 * Renders the proof at 120x40 through ink-testing-library and writes three
 * artifacts: frame.txt (the raw ANSI frame), snapshot.txt (the same frame as
 * plain text) and snapshot.html (truecolor, readable in a browser).
 * No screenshots and no browser are involved.
 */
import { writeFileSync } from 'node:fs';
import { createElement } from 'react';

process.env.FORCE_COLOR = '3';

const columns = 120;
const rows = 40;

// Dynamic import is deliberate: chalk captures FORCE_COLOR at module load, so
// Ink must load only after the variable is set. The path is known, not runtime.
const { render } = await import('ink-testing-library');
const { App } = await import('../src/App');

const instance = render(createElement(App, { columns, rows }));
await new Promise((resolve) => setTimeout(resolve, 250));
const frame = (instance.lastFrame() ?? '').replace(/\n$/, '');
instance.unmount();

if (frame.length === 0) {
  throw new Error('ink-testing-library produced no frame');
}

const plain = frame
  .replace(/\u001B\[[0-9;]*m/g, '')
  .split('\n')
  .map((line) => line.replace(/\s+$/, ''))
  .join('\n');

const target = (name: string): URL => new URL(`../${name}`, import.meta.url);

writeFileSync(target('frame.txt'), `${frame}\n`);
writeFileSync(target('snapshot.txt'), `${plain}\n`);
writeFileSync(target('snapshot.html'), html(frame));

console.log(`frame.txt       ${frame.split('\n').length} lines · ${frame.length} bytes · ANSI`);
console.log(`snapshot.txt    ${plain.split('\n').length} lines · ${plain.length} bytes · plain`);
console.log(`snapshot.html   ${html(frame).length} bytes · truecolor`);

function html(body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>duck. · ink proof · 120×40</title>
<style>
  :root {
    color-scheme: light;
    --paper: #f6f3ed;
    --ink: #211f1a;
    --muted: #736c5f;
    --line: #ddd8cc;
    --accent: #2e6a4e;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: var(--paper); }
  body {
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: 40px;
    font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    color: var(--ink);
  }
  main {
    width: min(100%, 1080px);
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--paper);
    box-shadow: 0 1px 0 rgb(33 31 26 / 3%), 0 18px 50px rgb(33 31 26 / 7%);
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 24px;
    padding: 18px 24px;
    border-bottom: 1px solid var(--line);
    letter-spacing: 0.09em;
    text-transform: uppercase;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 9px;
    color: var(--muted);
  }
  header b {
    color: var(--accent);
    font-weight: 600;
  }
  .frame {
    overflow-x: auto;
    padding: 24px;
  }
  pre {
    margin: 0;
    display: inline-block;
    min-width: 100%;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    line-height: 1.35;
    tab-size: 4;
    white-space: pre;
    color: var(--ink);
  }
  footer {
    padding: 12px 24px 18px;
    border-top: 1px solid var(--line);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 9px;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--muted);
  }
</style>
</head>
<body>
<main>
  <header><span><b>duck.</b> · pair-programming, kept in pages</span><span>ink proof · ${columns}×${rows}</span></header>
  <div class="frame"><pre>${ansiToHtml(body)}</pre></div>
  <footer>a static frame of the running terminal · .rubber-duck</footer>
</main>
</body>
</html>
`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

type Sgr = {
  fg?: string;
  bg?: string;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
  inverse?: boolean;
};

function applySgr(state: Sgr, params: number[]): Sgr {
  const next = { ...state };
  for (let index = 0; index < params.length; index += 1) {
    const code = params[index] ?? 0;
    if (code === 0) return {};
    if (code === 1) next.bold = true;
    else if (code === 2) next.dim = true;
    else if (code === 3) next.italic = true;
    else if (code === 4) next.underline = true;
    else if (code === 7) next.inverse = true;
    else if (code === 22) {
      next.bold = false;
      next.dim = false;
    } else if (code === 23) next.italic = false;
    else if (code === 24) next.underline = false;
    else if (code === 27) next.inverse = false;
    else if (code === 39) next.fg = undefined;
    else if (code === 49) next.bg = undefined;
    else if (code === 38 || code === 48) {
      const mode = params[index + 1];
      if (mode === 2) {
        const [r, g, b] = [params[index + 2], params[index + 3], params[index + 4]];
        if (r !== undefined && g !== undefined && b !== undefined) {
          const color = `rgb(${r} ${g} ${b})`;
          if (code === 38) next.fg = color;
          else next.bg = color;
        }
        index += 4;
      } else if (mode === 5) {
        index += 2;
      }
    }
  }
  return next;
}

function styleOf(state: Sgr): string {
  let fg = state.fg;
  let bg = state.bg;
  if (state.inverse) [fg, bg] = [bg ?? '#f6f3ed', fg ?? '#211f1a'];
  const declarations = [
    fg ? `color:${fg}` : '',
    bg ? `background:${bg}` : '',
    state.bold ? 'font-weight:700' : '',
    state.dim ? 'opacity:.62' : '',
    state.italic ? 'font-style:italic' : '',
    state.underline ? 'text-decoration:underline' : '',
  ].filter(Boolean);
  return declarations.join(';');
}

function ansiToHtml(value: string): string {
  const pattern = /\u001B\[([0-9;]*)m/g;
  let result = '';
  let state: Sgr = {};
  let cursor = 0;
  for (const match of value.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) {
      result += span(value.slice(cursor, index), state);
    }
    const params = (match[1] ?? '')
      .split(';')
      .filter((part) => part !== '')
      .map(Number);
    state = applySgr(state, params);
    cursor = index + match[0].length;
  }
  if (cursor < value.length) result += span(value.slice(cursor), state);
  return result;
}

function span(text: string, state: Sgr): string {
  if (text === '') return '';
  const style = styleOf(state);
  const body = escapeHtml(text);
  return style === '' ? body : `<span style="${style}">${body}</span>`;
}
