import { createFont, createTamagui, createTokens } from "tamagui"

/** The palette: dark greys with one blue-violet accent. Every surface in the app is one of these. */
export const palette = {
  paper: "#313338",
  paper2: "#2b2d31",
  card: "#383a40",
  ink: "#f2f3f5",
  slate: "#dbdee1",
  muted: "#b5bac1",
  faint: "#949ba4",
  line: "#3f4147",
  line2: "#4e5058",
  accent: "#5865f2",
  accentDark: "#c9cdfb",
  accentSoft: "rgba(88,101,242,0.3)",
  duck: "#57d28f",
  duckSoft: "rgba(87,210,143,0.16)",
  syn: "#f0b232",
  synSoft: "rgba(240,178,50,0.16)",
  dat: "#5cc0f0",
  datSoft: "rgba(92,192,240,0.16)",
  can: "#c79bf2",
  canSoft: "rgba(199,155,242,0.16)",
  tra: "#f58b8d",
  traSoft: "rgba(245,139,141,0.16)",
  edg: "#b8c46a",
  edgSoft: "rgba(184,196,106,0.16)",
  wat: "#d8c36a",
  watSoft: "rgba(216,195,106,0.16)",
  arc: "#e0a868",
  arcSoft: "rgba(224,168,104,0.16)",
  htm: "#f29bc4",
  htmSoft: "rgba(242,155,196,0.16)",
  railBg: "#1e1f22",
  railInk: "#dbdee1",
  railLogo: "#313338",
  railFg: "#b5bac1",
  railOn: "#5865f2",
  railOnFg: "#ffffff",
  railHover: "#35373c",
  codeBg: "#2b2d31",
  addBg: "rgba(35,165,89,0.15)",
  addFg: "#57d28f",
  delBg: "rgba(242,63,67,0.15)",
  delFg: "#f58b8d",
  hunkFg: "#949ba4",
  warnBg: "rgba(240,178,50,0.1)",
  warnLine: "rgba(240,178,50,0.4)",
  warnFg: "#f0d9a3",
  infoBg: "rgba(0,168,252,0.1)",
  infoLine: "rgba(0,168,252,0.4)",
  infoFg: "#a8dcfb",
  dangerFg: "#f58b8d",
  bubble: "#2b2d31",
  youSoft: "#404249",
  youFg: "#dbdee1",
  youLine: "#4e5058",
  accentLine: "rgba(88,101,242,0.6)",
  accentLineSoft: "rgba(88,101,242,0.4)",
  placeholder: "#949ba4",
  dockShadow: "rgba(0,0,0,0.5)",
  rowShadow: "rgba(0,0,0,0.2)",
  dotOn: "#23a559",
  dotOff: "#80848e",
  railHoverFg: "#f2f3f5",
  sendOff: "#404249",
  sendOn: "#ffffff",
  sendOffFg: "#949ba4",
  hoverRow: "rgba(78,80,88,0.3)",
} as const

export const FAMILY = {
  sans: '"gg sans", "Noto Sans", "Helvetica Neue", Helvetica, Arial, sans-serif',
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
    backgroundColor: palette.paper2,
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
  fonts: { body: sans, heading: sans, sans, serif, mono },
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
