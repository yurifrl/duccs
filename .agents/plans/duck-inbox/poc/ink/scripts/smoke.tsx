#!/usr/bin/env bun
/**
 * Renders the app through ink-testing-library and checks the pieces that make
 * the proof real: chrome, thread, duck-owned tabs, and the composer.
 */
import { createElement } from 'react';

process.env.FORCE_COLOR = '0';

const failures: string[] = [];

function check(name: string, condition: boolean) {
  if (condition) {
    console.log(`ok   ${name}`);
  } else {
    failures.push(name);
    console.log(`FAIL ${name}`);
  }
}

const stripAnsi = (value: string) => value.replaceAll(/\u001B\[[0-9;]*m/g, '');
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const { render } = await import('ink-testing-library');
  const { App } = await import('../src/App');
  const { chats } = await import('../src/data');

  const mount = async (props: Record<string, unknown> = {}) => {
    const instance = render(createElement(App, { columns: 120, rows: 40, ...props }));
    await sleep(80);
    const frame = () => stripAnsi(instance.lastFrame() ?? '');
    return { instance, frame };
  };

  const base = await mount();
  const first = base.frame();
  check('rail is present', first.includes('◧') && first.includes('▤') && first.includes('▦'));
  check('brand and sidebar', first.includes('duck.') && first.includes('C H A T S') && first.includes('#one-pass'));
  check('crumb and title', first.includes('CHAT · WALK IT ONCE') && first.includes('#one-pass'));
  check('versioned tabs', first.includes('chat 8') && first.includes('canvas v3') && first.includes('page v2'));
  check('system line names the ducks', first.includes('7 system ducks in #one-pass'));
  check('edit card', first.includes('PAIR PROGRAMMER · EDIT') && first.includes('One pass, both hands'));
  check('syntax variants', first.includes('for i := range items') && first.includes('for range items'));
  check('composer and hint', first.includes('message #one-pass') && first.includes('⏎ send'));
  base.instance.unmount();

  const canvas = await mount({ initialTab: 'canvas' });
  check('canvas page', canvas.frame().includes('CANVAS · V3') && canvas.frame().includes('One pass. Both hands.'));
  canvas.instance.unmount();

  const files = await mount({ initialTab: 'files' });
  check('files page', files.frame().includes('FILE WATCHER') && files.frame().includes('main.go'));
  files.instance.unmount();

  const explain = await mount({ initialTab: 'explain' });
  check('explain page', explain.frame().includes('EXPLAINER · V2') && explain.frame().includes('THREE THINGS TO KEEP'));
  explain.instance.unmount();

  const page = await mount({ initialTab: 'page' });
  check('page tab', page.frame().includes('PAGE · V2') && page.frame().includes('duck://one-pass/'));
  page.instance.unmount();

  const otherChat = await mount({ initialChat: chats[2]?.id });
  check('chat switching', otherChat.frame().includes('#guard-clauses') && otherChat.frame().includes('STOP BEFORE YOU WALK'));
  otherChat.instance.unmount();

  const scrolled = await mount();
  scrolled.instance.stdin.write('\u001B');
  await sleep(40);
  scrolled.instance.stdin.write('G');
  await sleep(80);
  const bottom = scrolled.frame();
  check('j/k thread scroll reaches the guard', bottom.includes('Guard the walk first'));
  scrolled.instance.unmount();

  const composer = await mount();
  composer.instance.stdin.write('/');
  await sleep(30);
  for (const char of 'ship it') composer.instance.stdin.write(char);
  await sleep(40);
  composer.instance.stdin.write('\r');
  await sleep(120);
  const sent = composer.frame();
  check('composer sends a local message', sent.includes('ship it') && sent.includes('you ·'));
  composer.instance.unmount();

  const tabs = await mount();
  tabs.instance.stdin.write('\u001B');
  await sleep(30);
  tabs.instance.stdin.write('l');
  await sleep(80);
  check('h/l switches tabs', tabs.frame().includes('CANVAS · V3'));
  tabs.instance.unmount();


  if (failures.length > 0) {
    console.error(`\n${failures.length} smoke check(s) failed`);
    process.exit(1);
  }
  console.log('\nsmoke: all checks passed');
}

await main();
