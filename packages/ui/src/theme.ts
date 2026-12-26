import { createFont, createTamagui, createTokens } from "tamagui"

/** The dark palette: dark greys with one blue-violet accent. Its keys are the palette's keys. */
const dark = {
  searchFill: "#ffffff10",
  headerTint: "#301d40",
  sidebarTint: "#2d2336",
  shell: "#19141f",
  editor: "#19191d",
  paper: "#222226",
  paper2: "#1e1e22",
  card: "#29292f",
  ink: "#eeeef0",
  slate: "#d3d2d9",
  muted: "#b5b3c1",
  faint: "#a09ea9",
  line: "#35353b",
  line2: "#484850",
  accent: "#7154ba",
  accentDark: "#bdabff",
  accentSoft: "#393046",
  duck: "#a2e1c9",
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
  sendOff: "#413950",
  sendOn: "#ffffff",
  sendOffFg: "#bdabff",
  hoverRow: "rgba(78,80,88,0.3)",
} as const

export type PaletteKey = keyof typeof dark

/** The light palette: the same roles on white. */
const light: Record<PaletteKey, string> = {
  searchFill: "#ffffff99",
  headerTint: "#f3eafa",
  sidebarTint: "#f2ecfa",
  shell: "#f0ecf5",
  editor: "#ffffff",
  paper: "#ffffff",
  paper2: "#f2f3f5",
  card: "#ebedef",
  ink: "#060607",
  slate: "#313338",
  muted: "#4e5058",
  faint: "#6d6f78",
  line: "#e1e2e4",
  line2: "#c4c9ce",
  accent: "#5865f2",
  accentDark: "#3c45a5",
  accentSoft: "rgba(88,101,242,0.15)",
  duck: "#1a7f4b",
  duckSoft: "rgba(26,127,75,0.12)",
  syn: "#946200",
  synSoft: "rgba(148,98,0,0.12)",
  dat: "#1c6e9c",
  datSoft: "rgba(28,110,156,0.12)",
  can: "#7b46b8",
  canSoft: "rgba(123,70,184,0.12)",
  tra: "#b8383b",
  traSoft: "rgba(184,56,59,0.12)",
  edg: "#5f6b1c",
  edgSoft: "rgba(95,107,28,0.12)",
  wat: "#7d6a12",
  watSoft: "rgba(125,106,18,0.12)",
  arc: "#99601f",
  arcSoft: "rgba(153,96,31,0.12)",
  htm: "#b03a78",
  htmSoft: "rgba(176,58,120,0.12)",
  railBg: "#e3e5e8",
  railInk: "#313338",
  railLogo: "#ffffff",
  railFg: "#4e5058",
  railOn: "#5865f2",
  railOnFg: "#ffffff",
  railHover: "#d4d7dc",
  codeBg: "#f2f3f5",
  addBg: "rgba(35,165,89,0.15)",
  addFg: "#1a7f4b",
  delBg: "rgba(242,63,67,0.12)",
  delFg: "#b8383b",
  hunkFg: "#6d6f78",
  warnBg: "rgba(240,178,50,0.14)",
  warnLine: "rgba(148,98,0,0.4)",
  warnFg: "#6b4700",
  infoBg: "rgba(0,168,252,0.1)",
  infoLine: "rgba(28,110,156,0.4)",
  infoFg: "#1c5478",
  dangerFg: "#b8383b",
  bubble: "#f2f3f5",
  youSoft: "#e3e5e8",
  youFg: "#313338",
  youLine: "#c4c9ce",
  accentLine: "rgba(88,101,242,0.6)",
  accentLineSoft: "rgba(88,101,242,0.35)",
  placeholder: "#6d6f78",
  dockShadow: "rgba(0,0,0,0.2)",
  rowShadow: "rgba(0,0,0,0.08)",
  dotOn: "#23a559",
  dotOff: "#80848e",
  railHoverFg: "#060607",
  sendOff: "#e3e5e8",
  sendOn: "#ffffff",
  sendOffFg: "#6d6f78",
  hoverRow: "rgba(116,127,141,0.12)",
}

/** The two modes the app draws in. */
export type Mode = "dark" | "light"

/** Each mode's real colors, for the few readers that cannot take a CSS variable (mermaid). */
export const modes: Record<Mode, Record<PaletteKey, string>> = { dark, light }

const keys = Object.keys(dark) as PaletteKey[]
const cssName = (key: PaletteKey): string => `--duck-${key}`
const declarations = (mode: Mode): string => keys.map((key) => `${cssName(key)}:${modes[mode][key]};`).join("")

/**
 * The palette. Every surface in the app is one of these. Each value is a CSS variable, so one
 * stylesheet (`paletteCss`) decides what every surface looks like in each mode and no component
 * knows which mode is on.
 */
export const palette = Object.fromEntries(keys.map((key) => [key, `var(${cssName(key)})`])) as Record<PaletteKey, string>

/**
 * The stylesheet behind `palette`: dark by default, light when the system asks for it.
 * `data-mode` on the root element overrides the system either way.
 */
export const paletteCss =
  `:root{color-scheme:dark;${declarations("dark")}}` +
  `@media (prefers-color-scheme: light){:root:not([data-mode="dark"]){color-scheme:light;${declarations("light")}}}` +
  `:root[data-mode="light"]{color-scheme:light;${declarations("light")}}`

/** What the person asked for: a mode, or whatever the system is in. */
export type ModeChoice = "system" | Mode

export const MODE_CHOICES: readonly ModeChoice[] = ["system", "light", "dark"]

/** Where the choice is kept: on this device, since a look belongs to a screen and not to a project. */
const MODE_STORE = "duck.mode"

/** The stored choice; `system` when nothing was chosen or nothing can be read. */
export function readModeChoice(): ModeChoice {
  try {
    const stored = globalThis.localStorage?.getItem(MODE_STORE)
    return stored === "light" || stored === "dark" ? stored : "system"
  } catch {
    return "system"
  }
}

/** Puts a choice on screen and remembers it: `data-mode` on the root is what `paletteCss` reads. */
export function applyModeChoice(choice: ModeChoice): void {
  if (typeof document !== "undefined") {
    if (choice === "system") delete document.documentElement.dataset.mode
    else document.documentElement.dataset.mode = choice
  }
  try {
    if (choice === "system") globalThis.localStorage?.removeItem(MODE_STORE)
    else globalThis.localStorage?.setItem(MODE_STORE, choice)
  } catch {
    // A device that refuses storage still shows the choice until the page closes.
  }
}

/** The mode on screen right now, as the stylesheet above resolves it. */
export function currentMode(): Mode {
  if (typeof document === "undefined") return "dark"
  const forced = document.documentElement.dataset.mode
  if (forced === "dark" || forced === "light") return forced
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"
}

export const FAMILY = {
  sans: 'system-ui, -apple-system, "Segoe UI", "Noto Sans", "DejaVu Sans", Arial, sans-serif',
  serif: '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Georgia, serif',
  mono: '"Liberation Mono", monospace',
} as const

/** Dockview is embedded below the room's menus, so keep its overlay stack local. */
export const dockCss = `
  .room-dock {
    --dv-group-view-background-color: var(--duck-paper);
    --dv-tabs-and-actions-container-height: 31px;
    --dv-tabs-and-actions-container-background-color: var(--duck-paper2);
    --dv-tab-font-size: 12px;
    --dv-tab-divider-color: var(--duck-line);
    --dv-separator-border: var(--duck-line);
    --dv-sash-color: var(--duck-line);
    --dv-active-sash-color: var(--duck-accent);
    --dv-activegroup-visiblepanel-tab-background-color: var(--duck-paper);
    --dv-activegroup-visiblepanel-tab-color: var(--duck-accentDark);
    --dv-inactivegroup-visiblepanel-tab-background-color: var(--duck-paper);
    --dv-inactivegroup-visiblepanel-tab-color: var(--duck-ink);
    --dv-activegroup-hiddenpanel-tab-background-color: var(--duck-paper2);
    --dv-activegroup-hiddenpanel-tab-color: var(--duck-muted);
    --dv-inactivegroup-hiddenpanel-tab-background-color: var(--duck-paper2);
    --dv-inactivegroup-hiddenpanel-tab-color: var(--duck-muted);
    --dv-drag-over-background-color: var(--duck-accentSoft);
    --dv-drag-over-border-color: var(--duck-accent);
    font: 12px/1.4 var(--duck-font-sans);
  }
  .room-dock .dv-render-overlay, .room-dock .dv-resize-container { --dv-overlay-z-index: 4; }
`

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
    fontFamily: FAMILY.sans,
    fontSize: 11,
    lineHeight: "16px",
    fontWeight: "600",
    letterSpacing: 0.6,
    textTransform: "uppercase" as const,
    color: palette.faint,
  },
} as const

/**
 * The widths at which the layout changes, as the mock draws them. A style names one as a clause
 * beside its default (`width={{ default: 244, narrow: "100%" }}`), so each unit says what it does
 * at each width and only the widths themselves live here.
 * - `narrow`: no room for columns side by side. The shell stacks into one column, the rail lies
 *   along the top, and the lists a column held run across instead of down.
 * - `phone`: a panel that sits beside the page takes the whole screen.
 */
export const media = {
  narrow: { maxWidth: 900 },
  phone: { maxWidth: 520 },
} as const

/**
 * On a phone every text box is 16px. Safari zooms the page into any box with smaller text and
 * leaves it zoomed, so this is one rule for all of them instead of a size on each: a box keeps the
 * size its own screen gives it everywhere else. It has to win over that size, hence `!important`.
 * The line stays short enough that a one-line box keeps the height its screen gave it.
 */
export const fieldCss = `
  :root { --duck-font-sans: ${FAMILY.sans}; --duck-font-mono: ${FAMILY.mono}; }
  :where(button,input,select,textarea) { font: inherit; font-family: var(--duck-font-sans); }
  @media (max-width:${media.phone.maxWidth}px){textarea,input{font-size:16px !important;line-height:18px !important}}
`

/**
 * The space a page keeps clear on its left and right, and its negative: what a page takes back
 * when one of its parts runs edge to edge. The shell sets the first; a part that bleeds uses both.
 */
export const pageGutter = { default: 30, narrow: 14 } as const
export const pageBleed = { default: -30, narrow: -14 } as const

/** The one Tamagui configuration (DESIGN §11): fonts, colors, spacing, mark styles, widths. */
export const tamaguiConfig = createTamagui({
  tokens,
  media,
  fonts: { body: sans, heading: sans, sans, serif, mono },
  themes: {
    app: {
      background: palette.paper,
      color: palette.ink,
      borderColor: palette.line2,
      borderColorHover: palette.line2,
      borderColorFocus: palette.accent,
      outlineColor: palette.accent,
      placeholderColor: palette.faint,
    },
  },
  defaultTheme: "app",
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
