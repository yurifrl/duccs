import { palette } from '../theme';

export type Style = {
  fg?: string;
  bg?: string;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
  inverse?: boolean;
};

export type Seg = Style & { text: string };
export type Row = Seg[];

export const S = (text: string, style: Style = {}): Seg => ({ text, ...style });

export const chars = (text: string): string[] => Array.from(text);

export const width = (text: string): number => chars(text).length;

export const rowWidth = (row: Row): number =>
  row.reduce((sum, seg) => sum + width(seg.text), 0);

export const rowText = (row: Row): string =>
  row.map((seg) => seg.text).join('');

export function truncate(text: string, max: number, tail = '…'): string {
  if (max <= 0) return '';
  const glyphs = chars(text);
  if (glyphs.length <= max) return text;
  if (max <= width(tail)) return glyphs.slice(0, max).join('');
  return glyphs.slice(0, max - width(tail)).join('') + tail;
}

export function truncateLeft(text: string, max: number, head = '…'): string {
  if (max <= 0) return '';
  const glyphs = chars(text);
  if (glyphs.length <= max) return text;
  if (max <= width(head)) return glyphs.slice(-max).join('');
  return head + glyphs.slice(-(max - width(head))).join('');
}

export function pad(text: string, target: number, align: 'left' | 'right' = 'left'): string {
  const clipped = truncate(text, target);
  const gap = ' '.repeat(Math.max(0, target - width(clipped)));
  return align === 'left' ? clipped + gap : gap + clipped;
}

export function wrap(text: string, max: number): string[] {
  if (max < 1) return [];
  if (text === '') return [''];
  const lines: string[] = [];

  for (const paragraph of text.split('\n')) {
    const words = paragraph.split(/ +/).filter((word) => word.length > 0);
    if (words.length === 0) {
      lines.push('');
      continue;
    }

    let line = '';
    for (const word of words) {
      if (width(word) > max) {
        if (line) {
          lines.push(line);
          line = '';
        }
        const glyphs = chars(word);
        while (glyphs.length > max) {
          lines.push(glyphs.splice(0, max).join(''));
        }
        line = glyphs.join('');
        continue;
      }
      if (line === '') {
        line = word;
      } else if (width(line) + 1 + width(word) <= max) {
        line += ' ' + word;
      } else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
  }

  return lines;
}

export function blank(target: number, style: Style = { bg: palette.paper }): Row {
  return [S(' '.repeat(Math.max(0, target)), style)];
}

export function fit(row: Row, target: number, fill: Style = { bg: palette.paper }): Row {
  const out: Row = [];
  let left = target;

  for (const seg of row) {
    if (left <= 0) break;
    const piece = truncate(seg.text, left);
    if (piece === '') continue;
    out.push({ ...seg, text: piece });
    left -= width(piece);
    if (width(seg.text) > width(piece)) break;
  }

  if (left > 0) out.push(S(' '.repeat(left), fill));
  return out;
}

export function lr(left: Row, right: Row, target: number, fill: Style = { bg: palette.paper }): Row {
  let rightWidth = rowWidth(right);
  if (rightWidth > target) {
    right = fit(right, target, fill);
    rightWidth = target;
  }
  const leftWidth = Math.max(0, target - rightWidth);
  return [...fit(left, leftWidth, fill), ...right];
}

export function withGutter(row: Row, gutter: number, target: number): Row {
  return fit([S(' '.repeat(gutter), { bg: palette.paper }), ...row], target);
}

export function rule(target: number, color: string = palette.line): Row {
  return [S('─'.repeat(Math.max(0, target)), { fg: color })];
}

export function boxTop(
  title: string,
  target: number,
  color: string = palette.line,
  titleColor: string = palette.muted,
): Row {
  const safeTitle = truncate(title, Math.max(1, target - 6));
  const dashCount = Math.max(0, target - width(safeTitle) - 5);
  return [
    S('┌─ ', { fg: color }),
    S(safeTitle, { fg: titleColor, bold: true }),
    S(' ', { fg: color }),
    S('─'.repeat(dashCount), { fg: color }),
    S('┐', { fg: color }),
  ];
}

export function boxBottom(target: number, color: string = palette.line): Row {
  return [
    S('└', { fg: color }),
    S('─'.repeat(Math.max(0, target - 2)), { fg: color }),
    S('┘', { fg: color }),
  ];
}

export function boxRow(content: Row, target: number, color: string = palette.line): Row {
  const inner = Math.max(0, target - 4);
  return [
    S('│', { fg: color }),
    S(' '),
    ...fit(content, inner),
    S(' '),
    S('│', { fg: color }),
  ];
}

export function titledBox(
  title: string,
  body: Row[],
  target: number,
  options: { color?: string; titleColor?: string; titleSuffix?: string } = {},
): Row[] {
  const color = options.color ?? palette.line;
  const titleColor = options.titleColor ?? palette.muted;
  const suffix = options.titleSuffix;
  const top = suffix
    ? lr(
        boxTop(title, target, color, titleColor),
        [S(` ${suffix} `, { fg: palette.faint, dim: true }), S('┐', { fg: color })],
        target,
      )
    : boxTop(title, target, color, titleColor);

  const rows: Row[] = [top];
  for (const bodyRow of body) rows.push(boxRow(bodyRow, target, color));
  if (body.length === 0) rows.push(boxRow([], target, color));
  rows.push(boxBottom(target, color));
  return rows;
}

export function numberedBoxBody(lines: Row[], target: number): Row[] {
  const inner = Math.max(0, target - 4);
  return lines.map((line, index) =>
    lr(
      [S(String(index + 1).padStart(2, ' '), { fg: palette.faint }), S('  '), ...fit(line, Math.max(1, inner - 4))],
      [],
      inner,
    ),
  );
}

export function accentBar(
  text: string,
  target: number,
  color: string = palette.accent,
  style: Style = {},
): Row[] {
  const inner = Math.max(1, target - 4);
  return wrap(text, inner).map((line) => [
    S('  '),
    S('▎', { fg: color }),
    S('  '),
    S(line, style),
  ]);
}

export function bullets(
  items: string[],
  target: number,
  color: string = palette.accent,
  textColor: string = palette.muted,
): Row[] {
  const rows: Row[] = [];
  const inner = Math.max(1, target - 5);
  for (const item of items) {
    const lines = wrap(item, inner);
    lines.forEach((line, index) => {
      rows.push([
        S(index === 0 ? '  • ' : '    ', { fg: index === 0 ? color : textColor }),
        S(line, { fg: textColor }),
      ]);
    });
  }
  return rows;
}

export function micro(text: string, color: string = palette.faint): Seg {
  return S(text, { fg: color, bold: true });
}
