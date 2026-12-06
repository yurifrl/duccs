import { palette } from '../theme';
import { S, fit, titledBox, type Row } from './rows';

export function codeLine(line: string): Row {
  const comment = line.indexOf('//');
  if (comment === -1) return [S(line, { fg: palette.ink })];
  return [
    S(line.slice(0, comment), { fg: palette.ink }),
    S(line.slice(comment), { fg: palette.faint, italic: true }),
  ];
}

export function buildCodeCard(
  lines: string[],
  contentWidth: number,
  title: string,
  color: string = palette.accent,
): Row[] {
  const boxWidth = contentWidth - 4;
  const body: Row[] = lines.map((line, index) => [
    S(String(index + 1).padStart(2, ' '), { fg: palette.faint }),
    S('  '),
    ...codeLine(line),
  ]);
  return titledBox(title, body, boxWidth, {
    color: palette.line,
    titleColor: color,
  }).map((row) => [S('  '), ...fit(row, boxWidth)]);
}
