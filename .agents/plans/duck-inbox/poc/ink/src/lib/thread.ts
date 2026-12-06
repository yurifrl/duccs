import type { Chat, Message, Ref, Variant } from '../data';
import { agents, palette } from '../theme';
import { buildCodeCard } from './code';
import { buildShelfFigure } from './figures';
import {
  S,
  accentBar,
  blank,
  fit,
  lr,
  micro,
  titledBox,
  wrap,
  type Row,
  type Style,
} from './rows';

export type ThreadLayout = {
  rows: Row[];
  starts: number[];
  messages: Message[];
};

const gutter = 2;
const bodyIndent = 2;

function agentOf(message: Message) {
  return agents[message.agent ?? 'duck'];
}

function headerRow(message: Message, contentWidth: number): Row {
  const agent = agentOf(message);
  const isEdit = message.kind === 'edit';
  const label = isEdit ? `${agent.label} · EDIT` : agent.label;
  const left: Row = [
    S(' '.repeat(gutter)),
    S(` ${agent.short} `, { fg: agent.color, bg: agent.soft, bold: true }),
    S(' '),
    S(agent.name, { fg: palette.ink, bold: true }),
    S('  '),
    S(label, { fg: agent.color, bold: true }),
  ];
  if (isEdit && message.file) {
    left.push(S('  '), S(message.file, { fg: palette.meta }));
  }
  return lr(
    left,
    message.when ? [S(message.when, { fg: palette.faint, dim: true })] : [],
    contentWidth,
  );
}

function textRows(text: string, contentWidth: number, style: Style = { fg: palette.ink }): Row[] {
  return wrap(text, contentWidth - gutter * 2).map((line) => [
    S(' '.repeat(gutter)),
    S(line, style),
  ]);
}

function buildDiff(message: Message, contentWidth: number): Row[] {
  const boxWidth = contentWidth - gutter * 2;
  const body: Row = [
    S(message.file ?? 'main.go', { fg: palette.ink, bold: true }),
    S('   '),
    S(message.stat ?? '+0 −0', { fg: palette.muted }),
    S('   '),
    S('working tree', { fg: palette.faint, dim: true }),
  ];
  const line = lr(
    body,
    [S('VIEW DIFF +', { fg: palette.accent, bold: true })],
    boxWidth - 4,
  );

  return [
    ...titledBox('EDIT', [line], boxWidth, {
      color: palette.line,
      titleColor: palette.accent,
    }),
  ].map((row) => [S(' '.repeat(gutter)), ...fit(row, boxWidth)]);
}

function buildVariants(
  variants: Variant[],
  contentWidth: number,
  color: string,
  soft: string,
): Row[] {
  const boxWidth = contentWidth - gutter * 2;
  const codeWidth = Math.min(
    30,
    Math.max(16, ...variants.map((variant) => variant.code.length)),
  );
  const noteWidth = Math.max(8, boxWidth - codeWidth - 3);
  const rows: Row[] = [];

  for (const [variantIndex, variant] of variants.entries()) {
    if (variantIndex > 0) rows.push(blank(contentWidth));
    const noteLines = wrap(variant.note, noteWidth);
    noteLines.forEach((line, index) => {
      const prefix: Row =
        index === 0
          ? [
              S(' '.repeat(gutter)),
              S(variant.code.padEnd(codeWidth), {
                fg: color,
                bg: soft,
                bold: true,
              }),
              S('   '),
            ]
          : [S(' '.repeat(gutter + codeWidth + 3))];
      rows.push(fit([...prefix, S(line, { fg: palette.muted })], contentWidth));
    });
  }

  return rows;
}

function buildSummary(title: string, items: string[], contentWidth: number): Row[] {
  const boxWidth = contentWidth - gutter * 2;
  const body: Row[] = items.map((item) => [
    S('  • ', { fg: palette.accent }),
    ...fit([S(item, { fg: palette.muted })], Math.max(1, boxWidth - 8)),
  ]);
  const card = titledBox(`SUMMARY · ${title.toUpperCase()}`, body, boxWidth, {
    color: palette.line,
    titleColor: palette.accent,
  }).map((row) => [S(' '.repeat(gutter)), ...fit(row, boxWidth)]);
  card.push([
    S(' '.repeat(gutter + 2)),
    S('three at most; a fourth means it is a table.', { fg: palette.faint, italic: true }),
  ]);
  return card;
}

function buildReplies(count: number): Row {
  return [
    S(' '.repeat(gutter)),
    S(` ${count} replies `, {
      fg: palette.accent,
      bg: palette.accentSoft,
      bold: true,
    }),
    S('  ', {}),
    S('↳', { fg: palette.faint }),
    S(' open the thread', { fg: palette.faint, dim: true }),
  ];
}

function buildBlock(block: NonNullable<Message['block']>, contentWidth: number): Row[] {
  switch (block.kind) {
    case 'shelf':
      return buildShelfFigure(contentWidth);
    case 'summary':
      return buildSummary(block.title, block.items, contentWidth);
    case 'code':
      return buildCodeCard(block.lines, contentWidth, `CODE · ${block.file}`);
  }
}

function buildAgent(message: Message, contentWidth: number): Row[] {
  const rows: Row[] = [headerRow(message, contentWidth)];
  const agent = agentOf(message);

  if (message.text) rows.push(...textRows(message.text, contentWidth));

  if (message.variants && message.variants.length > 0) {
    rows.push(blank(contentWidth));
    rows.push(...buildVariants(message.variants, contentWidth, agent.color, agent.soft));
  }

  if (message.foot) {
    rows.push(blank(contentWidth));
    rows.push(...accentBar(message.foot, contentWidth, agent.color, { fg: palette.ink, italic: true }));
  }

  if (message.block) {
    rows.push(blank(contentWidth));
    rows.push(...buildBlock(message.block, contentWidth));
  }

  if (message.cmd) {
    rows.push(
      fit(
        [
          S(' '.repeat(gutter)),
          S(` ${message.cmd.cmd} `, {
            fg: palette.accentDark,
            bg: palette.accentSoft,
            bold: true,
          }),
          S('  '),
          S(message.cmd.label, { fg: palette.muted }),
          S('   '),
          S(`→ ${message.cmd.tab}`, { fg: palette.faint, dim: true }),
        ],
        contentWidth,
      ),
    );
  }

  if (message.replies) {
    rows.push(blank(contentWidth));
    rows.push(fit(buildReplies(message.replies), contentWidth));
  }

  return rows;
}

function buildEdit(message: Message, contentWidth: number): Row[] {
  const rows: Row[] = [headerRow(message, contentWidth)];
  rows.push([
    S(' '.repeat(bodyIndent)),
    S('▎ ', { fg: palette.accent, bold: true }),
    S(message.title ?? 'Untitled edit', { fg: palette.ink, bold: true }),
  ]);
  if (message.blurb) rows.push(...textRows(message.blurb, contentWidth, { fg: palette.muted }));
  rows.push(blank(contentWidth));
  rows.push(...buildDiff(message, contentWidth));
  return rows;
}

function buildUser(message: Message, contentWidth: number): Row[] {
  const bubbleWidth = Math.min(66, Math.max(28, contentWidth - 4));
  const leftPad = Math.max(0, contentWidth - bubbleWidth - 2);
  const inner = bubbleWidth - 4;
  const prefix = ' '.repeat(leftPad);
  const rows: Row[] = [];

  const title = `you${message.when ? ` · ${message.when}` : ''}`;
  const dashCount = Math.max(0, bubbleWidth - 5 - title.length);
  rows.push([
    S(prefix),
    S('╭─ ', { fg: palette.userLine, bg: palette.user }),
    S(title, { fg: palette.accent, bg: palette.user, bold: true }),
    S(' ', { fg: palette.userLine, bg: palette.user }),
    S('─'.repeat(dashCount), { fg: palette.userLine, bg: palette.user }),
    S('╮', { fg: palette.userLine, bg: palette.user }),
    S('  '),
  ]);

  const lines = wrap(message.text ?? '', inner);
  for (const line of lines) {
    rows.push([
      S(prefix),
      S('│ ', { fg: palette.userLine, bg: palette.user }),
      ...fit([S(line, { fg: palette.ink })], inner, { bg: palette.user }),
      S(' ', { bg: palette.user }),
      S('│', { fg: palette.userLine, bg: palette.user }),
      S('  '),
    ]);
  }

  if (message.refs && message.refs.length > 0) {
    const chips: Row = [];
    message.refs.forEach((ref: Ref, index) => {
      if (index > 0) chips.push(S(' ', { bg: palette.user }));
      chips.push(
        S(ref.kind === 'file' ? ` FILE ${ref.id} ` : ` @ ${ref.id} `, {
          fg: palette.accentDark,
          bg: palette.accentSoft,
        }),
      );
    });
    rows.push([
      S(prefix),
      S('│ ', { fg: palette.userLine, bg: palette.user }),
      ...fit(chips, inner, { bg: palette.user }),
      S(' ', { bg: palette.user }),
      S('│', { fg: palette.userLine, bg: palette.user }),
      S('  '),
    ]);
  }

  rows.push([
    S(prefix),
    S('╰', { fg: palette.userLine, bg: palette.user }),
    S('─'.repeat(Math.max(0, bubbleWidth - 2)), { fg: palette.userLine, bg: palette.user }),
    S('╯', { fg: palette.userLine, bg: palette.user }),
    S('  '),
  ]);

  return rows;
}

function buildHidden(message: Message, contentWidth: number): Row[] {
  const boxWidth = contentWidth - gutter * 2;
  const titleRow = lr(
    [S(message.title ?? 'hidden', { fg: palette.muted, bold: true })],
    [S(' OPEN + ', { fg: palette.accent, bold: true })],
    boxWidth - 4,
  );
  const note = wrap(
    message.hiddenNote ?? 'one note, folded until you open it.',
    boxWidth - 4,
  ).map((line) => [S(line, { fg: palette.faint, italic: true })]);

  return titledBox('HIDDEN', [titleRow, ...note], boxWidth, {
    color: palette.lineSoft,
    titleColor: palette.faint,
  }).map((row) => [S(' '.repeat(gutter)), ...fit(row, boxWidth)]);
}

function buildSystem(message: Message, contentWidth: number): Row[] {
  const lines = wrap(message.text ?? '', contentWidth - gutter * 2 - 3);
  return lines.map((line, index) => [
    S(' '.repeat(gutter)),
    S(index === 0 ? '◈' : ' ', { fg: palette.accent, bold: true }),
    S('  '),
    S(line, { fg: palette.muted }),
  ]);
}

function buildMessage(message: Message, contentWidth: number): Row[] {
  switch (message.kind) {
    case 'edit':
      return buildEdit(message, contentWidth);
    case 'you':
      return buildUser(message, contentWidth);
    case 'hidden':
      return buildHidden(message, contentWidth);
    case 'system':
      return buildSystem(message, contentWidth);
    case 'agent':
      return buildAgent(message, contentWidth);
  }
}

export function buildThreadRows(
  chat: Chat,
  contentWidth: number,
  extra: Message[] = [],
): ThreadLayout {
  const messages = [...chat.msgs, ...extra];
  const rows: Row[] = [blank(contentWidth)];
  const starts: number[] = [];

  messages.forEach((message) => {
    starts.push(rows.length);
    rows.push(...buildMessage(message, contentWidth));
    rows.push(blank(contentWidth));
  });

  return { rows, starts, messages };
}
