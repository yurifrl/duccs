import { createFont, createTamagui, createTokens } from "tamagui"

/** The palette of the mock, verbatim. Every surface in the app is one of these. */
export const palette = {
  paper: "#f6f3ed",
  paper2: "#efece3",
  card: "#fffdf8",
  ink: "#211f1a",
  slate: "#4d483f",
  muted: "#736c5f",
  faint: "#a1988a",
  line: "#e1dbce",
  line2: "#d2cbbb",
  accent: "#2e6a4e",
  accentDark: "#1e4a35",
  accentSoft: "#e7efe8",
  duck: "#2e6a4e",
  duckSoft: "#e2efe6",
  syn: "#8a5a24",
  synSoft: "#f6ecdc",
  dat: "#2f5d7c",
  datSoft: "#e5eef4",
  can: "#6b4a86",
  canSoft: "#f0e8f6",
  tra: "#a2483d",
  traSoft: "#f7e8e4",
  edg: "#5b6330",
  edgSoft: "#eef0e1",
  wat: "#7a5a24",
  watSoft: "#f7eedb",
  arc: "#7b5b2e",
  arcSoft: "#f5ecdd",
  htm: "#8a4a6b",
  htmSoft: "#f7e9f0",
  railBg: "#1c1915",
  railInk: "#cfc7b6",
  railLogo: "#2c2721",
  railFg: "#9b9282",
  railOn: "#35302a",
  railOnFg: "#f3ecdc",
  railHover: "#2a251f",
  codeBg: "#fbf9f3",
  addBg: "#e9f2ea",
  addFg: "#245b3c",
  delBg: "#f8ece9",
  delFg: "#8d3f33",
  hunkFg: "#8b8373",
  warnBg: "#fbf2ed",
  warnLine: "#e6d3c9",
  warnFg: "#5c3a2e",
  infoBg: "#eef3f8",
  infoLine: "#b7c9d8",
  infoFg: "#2c4459",
  dangerFg: "#8d3f33",
  bubble: "#f1f5f0",
  youSoft: "#f3efe4",
  youFg: "#6d6351",
  youLine: "#e3dccb",
  accentLine: "#cfe0d5",
  accentLineSoft: "#d3e3d7",
  placeholder: "#a9a08f",
  dockShadow: "rgba(33,29,22,0.35)",
  rowShadow: "rgba(33,29,22,0.04)",
  dotOn: "#5d8f72",
  dotOff: "#a1988a",
  railHoverFg: "#e6dfd0",
  sendOff: "#d8d2c4",
  sendOn: "#f7f4ea",
  sendOffFg: "#8b8373",
  hoverRow: "rgba(255,253,248,0.6)",
} as const

export const FAMILY = {
  sans: 'ui-sans-serif, -apple-system, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
  serif: '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Georgia, serif',
  mono: '"SF Mono", "JetBrains Mono", "Cascadia Mono", ui-monospace, Menlo, monospace',
} as const

function scale(entries: [number, number][]) {
  const out: Record<string, number> = {}
  for (const [key, value] of entries) out[key] = value
  return out as unknown as Record<1, number>
}

const size = scale([
  [1, 9],
  [2, 9.5],
  [3, 10.5],
  [4, 11.5],
  [5, 12.5],
  [6, 13],
  [7, 14],
  [8, 16],
  [9, 18],
  [10, 27],
])

const lineHeight = scale([
  [1, 12],
  [2, 13],
  [3, 14],
  [4, 16],
  [5, 18],
  [6, 20],
  [7, 22],
  [8, 24],
  [9, 28],
  [10, 30],
])

const weight = { 4: "400", 5: "500", 6: "600", 7: "700" } as unknown as Record<1, string>
const letterSpacing = scale([
  [1, 0],
  [2, 0.02],
  [3, 0.06],
  [4, 0.11],
  [5, 0.14],
])

const sans = createFont({
  family: FAMILY.sans,
  size,
  lineHeight,
  weight,
  letterSpacing,
})
const serif = createFont({
  family: FAMILY.serif,
  size,
  lineHeight,
  weight,
  letterSpacing: scale([
    [1, 0],
    [2, -0.01],
    [3, -0.005],
    [4, 0],
    [5, 0.01],
  ]),
})
const mono = createFont({
  family: FAMILY.mono,
  size,
  lineHeight,
  weight,
  letterSpacing: scale([
    [1, 0.01],
    [2, 0.02],
    [3, 0.04],
    [4, 0.08],
    [5, 0.12],
  ]),
})

export const tokens = createTokens({
  color: palette,
  space: {
    0: 0,
    1: 2,
    2: 4,
    3: 6,
    4: 8,
    5: 10,
    6: 12,
    7: 14,
    8: 16,
    9: 18,
    10: 22,
    11: 26,
    12: 30,
  },
  size: {
    0: 0,
    1: 18,
    2: 22,
    3: 25,
    4: 26,
    5: 32,
    6: 48,
    7: 244,
    8: 900,
    9: 940,
  },
  radius: {
    1: 4,
    2: 5,
    3: 6,
    4: 8,
    5: 9,
    6: 12,
    7: 13,
    8: 20,
  },
  zIndex: { 0: 0, 1: 8, 2: 20 },
})

/**
 * The inline marks of §6: a mention, a code span and a reference chip.
 * Text is never parsed as HTML; these are the only shapes a mark takes.
 */
export const marks = {
  mention: {
    fontFamily: FAMILY.mono,
    fontSize: 11,
    fontWeight: "600",
    color: palette.accentDark,
    backgroundColor: palette.accentSoft,
    borderRadius: 5,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  code: {
    fontFamily: FAMILY.mono,
    fontSize: 11.5,
    fontWeight: "500",
    color: palette.ink,
    backgroundColor: "rgba(0,0,0,0.045)",
    borderRadius: 4,
    paddingHorizontal: 4,
  },
  kicker: {
    fontFamily: FAMILY.mono,
    fontSize: 9.5,
    fontWeight: "600",
    letterSpacing: 1.4,
    textTransform: "uppercase" as const,
    color: palette.faint,
  },
} as const

/** The one Tamagui configuration (DESIGN §11): fonts, colors, spacing, mark styles. */
export const tamaguiConfig = createTamagui({
  tokens,
  fonts: { body: sans, heading: serif, sans, serif, mono },
  themes: {
    light: {
      background: palette.paper,
      color: palette.ink,
      borderColor: palette.line2,
      borderColorHover: palette.line2,
      borderColorFocus: palette.accent,
      outlineColor: palette.accent,
      placeholderColor: palette.faint,
    },
  },
  defaultTheme: "light",
  settings: {
    allowedStyleValues: false,
    autocompleteSpecificTokens: false,
    onlyAllowShorthands: false,
  },
})

export type AppConfig = typeof tamaguiConfig

declare module "tamagui" {
  interface TamaguiCustomConfig extends AppConfig {}
}
