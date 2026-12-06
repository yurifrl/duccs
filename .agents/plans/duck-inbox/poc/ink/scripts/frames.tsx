#!/usr/bin/env bun
/** Throwaway: captures ANSI frames for the comparison page. Deleted after use. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createElement } from 'react';
import type { TabName } from '../src/theme';

process.env.FORCE_COLOR = '3';

// Dynamic: chalk reads FORCE_COLOR at module load, so Ink must load after it.
const { render } = await import('ink-testing-library');
const { App } = await import('../src/App');

type Case = { name: string; chat: string; tab: TabName; keys?: string };

const cases: Case[] = [
  { name: 'thread-top', chat: 'one-pass', tab: 'chat' },
  { name: 'thread-bottom', chat: 'one-pass', tab: 'chat', keys: 'G' },
  { name: 'canvas', chat: 'one-pass', tab: 'canvas' },
  { name: 'catalog', chat: 'messages-catalog', tab: 'chat' },
  { name: 'page', chat: 'one-pass', tab: 'page' },
];

const out = '/tmp/duckcaps/ink';
mkdirSync(out, { recursive: true });

for (const c of cases) {
  const instance = render(createElement(App, { columns: 120, rows: 40, initialChat: c.chat, initialTab: c.tab }));
  await Bun.sleep(180);
  if (c.keys) {
    instance.stdin.write(c.keys);
    await Bun.sleep(180);
  }
  const frame = (instance.lastFrame() ?? '').replace(/\n$/, '');
  instance.unmount();
  writeFileSync(`${out}/${c.name}.ansi`, `${frame}\n`);
  console.log(c.name, frame.split('\n').length, frame.length);
}
