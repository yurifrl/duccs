import type { Chat } from '../data';
import { palette } from '../theme';
import { buildCodeCard } from './code';
import { buildShelfFigure } from './figures';
import {
  S,
  accentBar,
  blank,
  fit,
  lr,
  micro,
  rule,
  titledBox,
  truncate,
  wrap,
  type Row,
} from './rows';

function introRows(kicker: string, title: string, deck: string | undefined, width: number): Row[] {
  const rows: Row[] = [
    blank(width),
    fit([S('  '), micro(kicker, palette.accent)], width),
    blank(width),
  ];
  rows.push(fit([S('  '), S(title, { fg: palette.ink, bold: true })], width));
  if (deck) {
    rows.push(blank(width));
    for (const line of wrap(deck, width - 4)) {
      rows.push(fit([S('    '), S(line, { fg: palette.muted })], width));
    }
  }
  return rows;
}

function glanceCell(index: string, label: string, width: number): Row {
  return [
    S(` ${index} `, { fg: palette.accent, bg: palette.accentSoft, bold: true }),
    ...fit([S(` ${label} `, { fg: palette.muted })], Math.max(4, width - 5)),
  ];
}

export function buildCanvasPage(chat: Chat, width: number): Row[] {
  const rows = introRows(
    `CANVAS · ${chat.tabs.canvas.toUpperCase()} · READ-ONLY`,
    chat.canvas.title,
    chat.canvas.deck,
    width,
  );
  rows.push(
    lr(
      [S('    '), S(chat.canvas.from, { fg: palette.faint, italic: true })],
      [S(`drawn by canvas duck · ${chat.tabs.canvas}`, { fg: palette.faint })],
      width,
    ),
  );
  rows.push(blank(width));

  const boxWidth = width - 4;
  const inner = boxWidth - 4;
  const cells: Row = [];
  const labels: [string, string][] = [
    ['01', 'principle'],
    ['02', 'shape'],
    ['03', 'cost'],
    ['04', 'version'],
  ];
  const cellWidth = Math.floor((inner - 3) / labels.length) - 1;
  labels.forEach(([index, label], position) => {
    if (position > 0) cells.push(S('│', { fg: palette.lineSoft }));
    cells.push(...glanceCell(index, label, cellWidth));
  });

  const glanceBody: Row[] = [
    lr(
      [
        S('4 components', { fg: palette.ink, bold: true }),
        S('  ·  ', { fg: palette.faint }),
        S(chat.tabs.canvas, { fg: palette.accent, bold: true }),
        S('  ·  ', { fg: palette.faint }),
        S('one walk, drawn once', { fg: palette.muted }),
      ],
      [S('canvas duck', { fg: palette.faint, italic: true })],
      inner,
    ),
    fit(cells, inner),
  ];
  const glance = titledBox('GLANCE', glanceBody, boxWidth, {
    color: palette.line,
    titleColor: palette.accent,
  });
  rows.push(...glance.map((row) => [S('  '), ...fit(row, boxWidth)]));
  rows.push(blank(width));

  rows.push(fit([S('  '), micro('THE IDEA')], width));
  rows.push(blank(width));
  for (const line of wrap(chat.explain.beats[0]?.[1] ?? '', width - 4)) {
    rows.push(fit([S('    '), S(line, { fg: palette.ink })], width));
  }
  rows.push(blank(width));

  rows.push(fit([S('  '), micro('THE SHAPE')], width));
  rows.push(blank(width));
  rows.push(...buildCodeCard(chat.canvas.code, width, 'SHAPE · GO'));
  rows.push(blank(width));

  rows.push(fit([S('  '), micro('THE SHELF')], width));
  rows.push(blank(width));
  rows.push(...buildShelfFigure(width));
  rows.push(blank(width));

  rows.push(fit([S('  '), micro('THE COST')], width));
  for (const line of accentBar(chat.canvas.cost, width, palette.accent, {
    fg: palette.muted,
    italic: true,
  })) {
    rows.push(fit(line, width));
  }
  rows.push(blank(width));

  rows.push(
    lr(
      [S('  '), S(`canvas ${chat.tabs.canvas} · the thread is the source`, { fg: palette.faint })],
      [S('read-only ', { fg: palette.faint }), S('↳ open chat', { fg: palette.accent, dim: true })],
      width,
    ),
  );
  return rows;
}

export function buildFilesPage(chat: Chat, width: number): Row[] {
  const watching = chat.watched.filter((file) => file.state === 'watching').length;
  const paused = chat.watched.length - watching;
  const rows = introRows(
    `FILE WATCHER · ${watching} WATCHING · ${paused} PAUSED`,
    'Watched by the duck.',
    'A watched file is read before a reply and looked at again after a change. The list belongs to the thread, not to a popup.',
    width,
  );
  rows.push(blank(width));

  const boxWidth = width - 4;
  for (const file of chat.watched) {
    const active = file.state === 'watching';
    const inner = boxWidth - 4;
    const toggle = active
      ? S(' ● on ', { fg: palette.accentDark, bg: palette.accentSoft, bold: true })
      : S(' ○ off ', { fg: palette.faint, bg: palette.lineSoft });
    const body: Row[] = [
      lr(
        [S(file.path, { fg: palette.ink, bold: active })],
        [S(file.stat ?? '—', { fg: active ? palette.accent : palette.faint }), S('  '), toggle],
        inner,
      ),
      lr(
        [
          S(
            active
              ? 'read before a reply · watched on every turn'
              : 'paused by you · still in the thread',
            { fg: palette.muted, italic: true },
          ),
        ],
        [S(`by ${file.by}`, { fg: palette.faint })],
        inner,
      ),
    ];
    const card = titledBox(active ? 'WATCHING' : 'PAUSED', body, boxWidth, {
      color: active ? palette.line : palette.lineSoft,
      titleColor: active ? palette.accent : palette.faint,
      titleSuffix: file.when,
    });
    rows.push(...card.map((row) => [S('  '), ...fit(row, boxWidth)]));
    rows.push(blank(width));
  }

  rows.push(
    fit(
      [
        S('  '),
        S('＋ ', { fg: palette.faint }),
        S('/files name.md', { fg: palette.accent, bold: true }),
        S('   add a watch from the composer', { fg: palette.muted }),
      ],
      width,
    ),
  );
  rows.push(blank(width));
  rows.push(
    fit(
      [
        S('  '),
        S('a paused file keeps its last read; the next change does not wake it.', {
          fg: palette.faint,
          italic: true,
        }),
      ],
      width,
    ),
  );
  return rows;
}

export function buildExplainPage(chat: Chat, width: number): Row[] {
  const rows = introRows(
    `EXPLAINER · ${chat.tabs.explain.toUpperCase()} · BLIND`,
    chat.explain.title,
    'One instruction in, one message out. The explainer reads the thread and never edits it.',
    width,
  );
  rows.push(blank(width));

  const boxWidth = width - 4;
  const inner = boxWidth - 4;
  const body: Row[] = [];
  chat.explain.beats.slice(0, 2).forEach((beat, index) => {
    for (const line of wrap(beat[1], inner)) {
      body.push(fit([S(line, { fg: palette.ink })], inner));
    }
    if (index === 0) body.push(blank(inner));
  });
  body.push(blank(inner));
  body.push(fit(rule(inner, palette.lineSoft), inner));
  body.push(blank(inner));
  body.push(fit([micro('THREE THINGS TO KEEP')], inner));
  body.push(blank(inner));
  for (const bullet of chat.explain.bullets) {
    for (const [index, line] of wrap(bullet, inner - 4).entries()) {
      body.push(
        fit(
          [
            S(index === 0 ? '  • ' : '    ', { fg: palette.accent }),
            S(line, { fg: palette.muted }),
          ],
          inner,
        ),
      );
    }
  }
  body.push(blank(inner));
  body.push(
    lr(
      [S('one reply, no edits', { fg: palette.faint, italic: true })],
      [S(`blind · ${chat.tabs.explain}`, { fg: palette.faint })],
      inner,
    ),
  );
  const card = titledBox('THE SHORT VERSION', body, boxWidth, {
    color: palette.line,
    titleColor: palette.accent,
    titleSuffix: chat.tabs.explain,
  });
  rows.push(...card.map((row) => [S('  '), ...fit(row, boxWidth)]));
  rows.push(blank(width));
  rows.push(
    fit(
      [
        S('  '),
        S('the explainer asks nothing back; the next question is still yours to type.', {
          fg: palette.faint,
          italic: true,
        }),
      ],
      width,
    ),
  );
  return rows;
}

function statsRow(stats: [string, string][], width: number): Row {
  const cells = stats.map(([value, label]) => [
    S(value, { fg: palette.accent, bold: true }),
    S(` ${label}`, { fg: palette.faint }),
  ]);
  const row: Row = [];
  cells.forEach((cell, index) => {
    if (index > 0) row.push(S('    '));
    row.push(...cell);
  });
  return fit([S('  '), ...row], width);
}

function pageZone(index: string, label: string, value: string, width: number): Row[] {
  const valueWidth = Math.max(8, width - 18);
  return wrap(value, valueWidth).map((line, lineIndex) =>
    fit(
      lineIndex === 0
        ? [
            S(` ${index} `, { fg: palette.accent, bg: palette.accentSoft, bold: true }),
            S('  '),
            S(label.padEnd(10), { fg: palette.faint, bold: true }),
            S(line, { fg: palette.ink }),
          ]
        : [S(' '.repeat(16)), S(line, { fg: palette.ink })],
      width,
    ),
  );
}

export function buildHandoverPage(chat: Chat, width: number): Row[] {
  const rows = introRows(
    `PAGE · ${chat.tabs.page.toUpperCase()} · BUILT FROM THE THREAD`,
    chat.page.title,
    'A page is the thread made legible: the question, the sketch, the proof, and the hand it leaves behind.',
    width,
  );
  rows.push(
    lr(
      [S('    '), S(chat.canvas.from, { fg: palette.faint, italic: true })],
      [S(truncate(chat.page.path, Math.max(12, Math.floor(width / 2))), { fg: palette.meta })],
      width,
    ),
  );
  rows.push(blank(width));

  const boxWidth = width - 4;
  const inner = boxWidth - 4;
  const body: Row[] = [];
  for (const line of wrap(chat.page.body, inner)) {
    body.push(fit([S(line, { fg: palette.muted })], inner));
  }
  body.push(blank(inner));
  body.push(...pageZone('01', 'QUESTION', chat.tagline, inner));
  body.push(...pageZone('02', 'SKETCH', chat.canvas.from, inner));
  body.push(...pageZone('03', 'PROOF', chat.page.figure, inner));
  body.push(...pageZone('04', 'NEXT HAND', chat.page.closing, inner));
  body.push(blank(inner));
  body.push(fit(rule(inner, palette.lineSoft), inner));
  body.push(blank(inner));
  body.push(statsRow(chat.page.stats, inner));
  body.push(blank(inner));
  body.push(
    lr(
      [S('rendered by html duck · one page per thread', { fg: palette.faint })],
      [S('OPEN PAGE ↗', { fg: palette.accent, bold: true })],
      inner,
    ),
  );

  const card = titledBox('PAGE', body, boxWidth, {
    color: palette.line,
    titleColor: palette.accent,
    titleSuffix: chat.tabs.page,
  });
  rows.push(...card.map((row) => [S('  '), ...fit(row, boxWidth)]));
  rows.push(blank(width));
  rows.push(
    fit(
      [
        S('  '),
        S(`${chat.tabs.page} is a version, not an overwrite — the page moves when the thread does.`, {
          fg: palette.faint,
          italic: true,
        }),
      ],
      width,
    ),
  );
  return rows;
}
