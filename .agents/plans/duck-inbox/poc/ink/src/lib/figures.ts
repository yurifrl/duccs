import { palette } from '../theme';
import { S, blank, fit, micro, titledBox, type Row } from './rows';

const gutter = 2;

function shelfValueRow(
  value: string,
  connector: string,
  drawer: string,
  drawerLabel: string,
  leftWidth: number,
  connectorWidth: number,
  rightWidth: number,
): Row {
  return fit(
    [
      ...fit([S(` ${value}`, { fg: palette.ink, bold: true })], leftWidth),
      S(connector.padEnd(connectorWidth), { fg: palette.line }),
      ...fit(
        [
          S(` ${drawer}   `, { fg: palette.faint }),
          S(drawerLabel, {
            fg: drawerLabel === '—' ? palette.faint : palette.ink,
            bold: drawerLabel !== '—',
          }),
        ],
        rightWidth,
      ),
    ],
    leftWidth + connectorWidth + rightWidth,
  );
}

export function buildShelfFigure(contentWidth: number): Row[] {
  const boxWidth = Math.min(contentWidth - gutter * 2, contentWidth);
  const inner = boxWidth - 4;
  const rightWidth = Math.min(24, Math.max(18, Math.floor(inner * 0.34)));
  const leftWidth = Math.min(20, Math.max(15, inner - rightWidth - 12));
  const connectorWidth = Math.max(4, inner - leftWidth - rightWidth);

  const top: Row = fit(
    [
      S('WHAT YOU’VE WALKED', { fg: palette.faint, bold: true }),
      S(' '.repeat(Math.max(1, connectorWidth))),
      S('THE SHELF · FOUR DRAWERS', { fg: palette.faint, bold: true }),
    ],
    inner,
  );

  const rows: Row[] = [top, blank(inner, { bg: palette.paper })];
  rows.push(
    shelfValueRow('3', '  ─────────────╮', '0', '—', leftWidth, connectorWidth, rightWidth),
  );
  rows.push(
    shelfValueRow('7', '  ─────────────┤', '1', '—', leftWidth, connectorWidth, rightWidth),
  );
  rows.push(
    shelfValueRow('10', '  ─────────────┼──╮', '2', '10  14', leftWidth, connectorWidth, rightWidth),
  );
  rows.push(
    shelfValueRow('14', '  ─────────────╯  │', '3', '3   7', leftWidth, connectorWidth, rightWidth),
  );
  rows.push(
    fit(
      [
        S(' '.repeat(leftWidth)),
        S((' '.repeat(18) + '╰────').padEnd(connectorWidth), { fg: palette.line }),
        S(' '.repeat(rightWidth)),
      ],
      inner,
    ),
  );

  const card = titledBox('ONE WALK · TWO LANES', rows, boxWidth, {
    color: palette.line,
    titleColor: palette.muted,
  }).map((row) => [S(' '.repeat(gutter)), ...fit(row, boxWidth)]);

  const caption = [
    S(' '.repeat(gutter)),
    micro('FIG. 1  ', palette.faint),
    micro('FOUR ITEMS, TWO LANES, ONE READ PER STEP', palette.faint),
  ];
  return [...card, fit(caption, contentWidth)];
}
