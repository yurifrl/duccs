import { chats, firstWhen, lastWhen, type Chat } from '../data';
import { palette, tabNames, tabCrumbs, type TabName } from '../theme';
import {
  S,
  blank,
  fit,
  lr,
  micro,
  rowWidth,
  rule,
  titledBox,
  truncate,
  width,
  wrap,
  type Row,
} from './rows';

const sidebarWidth = 26;
const railWidth = 3;

export const chromeWidths = { rail: railWidth, sidebar: sidebarWidth };

export function buildRail(rows: number): Row[] {
  const out: Row[] = Array.from({ length: rows }, () => blank(railWidth, { bg: palette.rail }));
  const put = (at: number, glyph: string, style: Parameters<typeof S>[1]) => {
    if (at < 0 || at >= rows) return;
    out[at] = [S(` ${glyph} `, { bg: palette.rail, ...style })];
  };

  put(2, 'd', { fg: '#8fbfa5', bold: true });
  put(5, '◧', { fg: palette.rail, bg: '#8fbfa5', bold: true });
  put(8, '▤', { fg: palette.railInk });
  put(11, '▦', { fg: palette.railInk });
  put(rows - 7, '?', { fg: palette.railFaint });
  put(rows - 4, '⌂', { fg: palette.railInk });
  put(rows - 1, '●', { fg: '#8fbfa5' });

  return out;
}

function sidebarRow(content: Row, active: boolean): Row {
  const bg = active ? palette.accentSoft : palette.paper;
  const inner = fit(content, sidebarWidth - 1, { bg });
  return [...inner, S('│', { fg: palette.line, bg })];
}

export function buildSidebar(chatIndex: number, rows: number): Row[] {
  const out: Row[] = [];
  out.push(sidebarRow([], false));
  out.push(
    sidebarRow(
      [S(' duck', { fg: palette.ink, bold: true }), S('.', { fg: palette.accent, bold: true })],
      false,
    ),
  );
  out.push(sidebarRow([S(' pair-programming,', { fg: palette.muted })], false));
  out.push(sidebarRow([S(' kept in pages', { fg: palette.muted })], false));
  out.push(sidebarRow([], false));

  const chatsLabel = ' C H A T S';
  out.push(
    sidebarRow(
      lr(
        [S(chatsLabel, { fg: palette.faint, bold: true })],
        [S('5 ', { fg: palette.faint }), S('rooms', { fg: palette.faint })],
        sidebarWidth - 2,
      ),
      false,
    ),
  );
  out.push(sidebarRow([], false));

  chats.forEach((chat, index) => {
    const active = index === chatIndex;
    const bg = active ? palette.accentSoft : palette.paper;
    const titleRow: Row = [
      S(' ', { bg }),
      S(active ? '▌' : ' ', { fg: palette.accent, bg }),
      S(' ', { bg }),
      S(`#${chat.id}`, {
        fg: active ? palette.accentDark : palette.muted,
        bg,
        bold: active,
      }),
    ];
    out.push(
      sidebarRow(
        lr(
          titleRow,
          [
            S(String(chat.unread), {
              fg: active ? palette.accent : palette.faint,
              bg,
              bold: active,
            }),
            S(' ', { bg }),
          ],
          sidebarWidth - 1,
          { bg },
        ),
        active,
      ),
    );
    out.push(
      sidebarRow(
        [
          S('   ', { bg }),
          S(truncate(chat.preview, 18), { fg: active ? palette.muted : palette.faint, bg }),
        ],
        active,
      ),
    );
    out.push(sidebarRow([], false));
  });

  while (out.length < rows - 2) out.push(sidebarRow([], false));
  if (out.length >= rows - 2) out.length = Math.max(0, rows - 2);

  out.push(
    sidebarRow(
      [S(' '.repeat(sidebarWidth - 1), { fg: palette.lineSoft, bg: palette.paper })],
      false,
    ),
  );
  out[rows - 2] = sidebarRow(
    [
      S(' ', { bg: palette.paper }),
      S('─'.repeat(sidebarWidth - 4), { fg: palette.line }),
      S(' ', { bg: palette.paper }),
    ],
    false,
  );
  out.push(
    sidebarRow(
      [S(' local ', { fg: palette.faint }), S('· ', { fg: palette.line }), S('.rubber-duck', { fg: palette.faint })],
      false,
    ),
  );

  return out.slice(0, rows);
}

function subtitleFor(chat: Chat, tab: TabName): string {
  switch (tab) {
    case 'chat':
      return chat.system.replaceAll('file watcher', 'file\u00A0watcher');
    case 'canvas':
      return `canvas duck · ${chat.tabs.canvas} · ${chat.canvas.from}`;
    case 'files':
      return `file watcher · ${chat.watched.filter((file) => file.state === 'watching').length} watching · ${
        chat.watched.filter((file) => file.state === 'paused').length
      } paused`;
    case 'explain':
      return `explainer duck · ${chat.tabs.explain} · ${chat.canvas.from}`;
    case 'page':
      return `html duck · ${chat.tabs.page} · ${chat.page.path}`;
  }
}

export function headerHeight(chat: Chat, tabIndex: number, contentWidth: number): number {
  const tab = tabNames[tabIndex] ?? 'chat';
  return 7 + wrap(subtitleFor(chat, tab), contentWidth).length;
}

function tabChunks(chat: Chat, tabIndex: number): { label: string; value: string; active: boolean }[] {
  return tabNames.map((tab, index) => ({
    label: tab,
    value: chat.tabs[tab],
    active: index === tabIndex,
  }));
}

export function buildHeader(
  chat: Chat,
  tabIndex: number,
  indicator: string,
  contentWidth: number,
  messageCount: number = chat.msgs.length,
): Row[] {
  const tab = tabNames[tabIndex] ?? 'chat';
  const out: Row[] = [];
  out.push(blank(contentWidth));

  out.push(
    lr(
      [
        S(tabCrumbs[tab], { fg: palette.meta, bold: true }),
        S(' · ', { fg: palette.faint }),
        S(chat.tag, { fg: palette.muted, bold: true }),
      ],
      [
        S(firstWhen(chat), { fg: palette.faint, dim: true }),
        S(' → ', { fg: palette.line }),
        S(lastWhen(chat), { fg: palette.faint, dim: true }),
      ],
      contentWidth,
    ),
  );

  if (tab === 'chat') {
    out.push(
      lr(
        [
          S('#', { fg: palette.accent, bold: true }),
          S(chat.id, { fg: palette.ink, bold: true }),
        ],
        [S(`${chat.unread} unread`, { fg: palette.faint, dim: true })],
        contentWidth,
      ),
    );
  } else {
    const version = chat.tabs[tab];
    out.push(
      lr(
        [
          S(tab, { fg: palette.ink, bold: true }),
          S('  ', { bg: palette.accentSoft }),
          S(` ${version} `, { fg: palette.accent, bg: palette.accentSoft, bold: true }),
        ],
        [
          S(
            tab === 'files' ? 'watch list' : tab === 'page' ? 'handover' : tab === 'explain' ? 'one idea' : 'read only',
            { fg: palette.faint, dim: true },
          ),
        ],
        contentWidth,
      ),
    );
  }

  out.push(blank(contentWidth));

  const chunks = tabChunks(chat, tabIndex);
  const tabsRow: Row = [];
  chunks.forEach((chunk, index) => {
    if (index > 0) {
      tabsRow.push(S(' │ ', { fg: palette.line }));
    }
    tabsRow.push(
      S(chunk.label, {
        fg: chunk.active ? palette.ink : palette.muted,
        bold: chunk.active,
      }),
    );
    tabsRow.push(S(' '));
    tabsRow.push(
      S(chunk.value, {
        fg: chunk.active ? palette.accent : palette.faint,
        bold: chunk.active,
        dim: !chunk.active,
      }),
    );
  });
  const underlineFixed: Row = [];
  chunks.forEach((chunk, index) => {
    if (index > 0) underlineFixed.push(S('   '));
    underlineFixed.push(
      S('━'.repeat(chunk.label.length + 1 + chunk.value.length), {
        fg: chunk.active ? palette.accent : palette.paper,
      }),
    );
  });
  out.push(fit(tabsRow, contentWidth));
  out.push(fit(underlineFixed, contentWidth));

  out.push(lr(rule(contentWidth), [S(' ', {}), S(indicator, { fg: palette.faint, dim: true })], contentWidth));

  const subtitle = subtitleFor(chat, tab);
  for (const line of wrap(subtitle, contentWidth)) {
    out.push([S(line, { fg: palette.muted })]);
  }

  return out;
}

export function buildComposer(
  chat: Chat,
  draft: string,
  focused: boolean,
  contentWidth: number,
): { rows: Row[]; height: number } {
  const rows: Row[] = [];
  rows.push(blank(contentWidth));

  const border = focused ? palette.accent : palette.line;
  const boxWidth = Math.max(28, contentWidth - 4);
  const interior = Math.max(1, boxWidth - 2);
  const chip = S(' you ', {
    fg: palette.accentDark,
    bg: palette.accentSoft,
    bold: true,
  });
  const send = S(' SEND ⏎ ', {
    fg: palette.paper,
    bg: focused ? palette.accentDark : palette.accent,
    bold: true,
  });
  const inputWidth = Math.max(1, interior - rowWidth([chip]) - rowWidth([send]) - 4);
  const bar = (left: string, right: string): Row => [
    S('  '),
    S(left + '─'.repeat(Math.max(0, boxWidth - 2)) + right, { fg: border }),
    S('  '),
  ];

  const room = focused ? inputWidth - 1 : inputWidth;
  const placeholder =
    [
      `message #${chat.id} — @ to mention a duck, /files name.md to pick a file`,
      `message #${chat.id} — @ to mention a duck, /files name.md…`,
      `message #${chat.id} — @ a duck, /files name.md…`,
      `message #${chat.id} — @ a duck, /files…`,
    ].find((candidate) => width(candidate) <= room) ?? `message #${chat.id}…`;
  const shownText =
    draft.length > 0 ? truncate(draft, room) : placeholder;
  const input = fit(
    [
      ...(focused ? [S('▏', { fg: palette.accent, bg: palette.card, bold: true })] : []),
      S(shownText, {
        fg: draft.length > 0 ? palette.ink : palette.faint,
        bg: palette.card,
        dim: draft.length === 0,
      }),
    ],
    inputWidth,
    { bg: palette.card },
  );

  rows.push(bar('╭', '╮'));
  rows.push(
    fit(
      [
        S('  '),
        S('│', { fg: border, bg: palette.card }),
        S(' ', { bg: palette.card }),
        chip,
        S(' ', { bg: palette.card }),
        ...input,
        S(' ', { bg: palette.card }),
        send,
        S(' ', { bg: palette.card }),
        S('│', { fg: border, bg: palette.card }),
        S('  '),
      ],
      contentWidth,
    ),
  );
  rows.push(bar('╰', '╯'));
  rows.push(blank(contentWidth));

  const hint = [
    S('@ mention a duck', { fg: palette.muted }),
    S(' · ', { fg: palette.line }),
    S('/files watch list', { fg: palette.accent }),
    S(' · ', { fg: palette.line }),
    S('/files name.md pick a file', { fg: palette.accent }),
    S(' · ', { fg: palette.line }),
    S('⏎ send', { fg: palette.muted }),
  ];
  const hintLines = wrap(hint.map((seg) => seg.text).join(''), contentWidth);
  if (hintLines.length === 1) {
    rows.push(fit(hint, contentWidth));
  } else {
    for (const lineText of hintLines) rows.push([S(lineText, { fg: palette.faint })]);
  }

  return { rows, height: rows.length };
}

export function buildHelp(contentWidth: number): Row[] {
  const rows: Row[] = [];
  rows.push(blank(contentWidth));
  rows.push([micro('KEYBOARD · LOCAL', palette.accent)]);
  rows.push([S('duck keeps its hands on the keys.', { fg: palette.ink, bold: true })]);
  rows.push(blank(contentWidth));
  for (const line of wrap(
    'Every pane in this proof is a still life: a rail, five rooms, one thread, and the ducks that keep it. The keys move through it without a mouse.',
    contentWidth,
  )) {
    rows.push([S(line, { fg: palette.muted })]);
  }
  rows.push(blank(contentWidth));

  const keys: [string, string][] = [
    ['1–5', 'open a chat'],
    ['h / l', 'previous / next tab'],
    ['tab', 'next tab'],
    ['shift+tab', 'previous tab'],
    ['j / k', 'scroll the thread'],
    ['g / G', 'top / bottom'],
    ['/', 'write a message'],
    ['esc', 'leave the input'],
    ['?', 'close this card'],
    ['q', 'quit'],
  ];
  const body: Row[] = [];
  for (const [key, description] of keys) {
    body.push([
      S('  ', {}),
      S(key.padEnd(7), { fg: palette.accent, bold: true }),
      S(description, { fg: palette.muted }),
    ]);
  }
  rows.push(...titledBox('KEYS', body, contentWidth, { color: palette.line }));
  rows.push(blank(contentWidth));
  rows.push([S('local · .rubber-duck · ink proof', { fg: palette.faint, dim: true })]);

  return rows;
}

export function padMainRows(rows: Row[], mainWidth: number, contentWidth: number): Row[] {
  return rows.map((row) => {
    const body = row.length === 0 ? blank(contentWidth) : fit(row, contentWidth);
    return fit([S('  ', { bg: palette.paper }), ...body, S('  ', { bg: palette.paper })], mainWidth);
  });
}
