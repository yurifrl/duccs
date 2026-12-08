import { View } from "tamagui"

import { FAMILY, palette } from "../theme"

/**
 * How a duck-drawn figure draws each part. The figure's markup names its parts (`box`, `dot`,
 * `lnk`, …) and carries no color of its own, so these rules are the one place the figure's palette
 * lives, and every value is a palette variable: the mode decides the figure the same way it decides
 * every other surface.
 */
const parts: Record<string, string> = {
  svg: "display:block;width:100%;height:auto",
  text: `font-family:${FAMILY.mono}`,
  ".lbl": `font-size:8.5px;fill:${palette.faint};letter-spacing:.1em`,
  ".val": `font-size:11px;fill:${palette.ink};letter-spacing:.01em`,
  ".note": `font-size:8.5px;fill:${palette.faint};letter-spacing:.03em`,
  ".box": `fill:${palette.card};stroke:${palette.line2}`,
  ".diamond": `fill:${palette.card};stroke:${palette.line2}`,
  ".pill": `fill:${palette.card};stroke:${palette.line2}`,
  ".drawer": `fill:${palette.card};stroke:${palette.line2}`,
  ".chipbox": `fill:${palette.paper};stroke:${palette.line2}`,
  ".rail": `stroke:${palette.line2};stroke-dasharray:2 4`,
  ".tick": `stroke:${palette.line}`,
  ".dot": `fill:${palette.duckSoft};stroke:${palette.line2}`,
  ".buf": `fill:${palette.duckSoft};stroke:${palette.line2}`,
  ".valchip": `fill:${palette.duckSoft};stroke:${palette.line2}`,
  ".dcap": `font-size:9px;fill:${palette.duck}`,
  ".slotno": `font-size:10px;fill:${palette.faint}`,
  ".chipval": `font-size:10px;fill:${palette.duck}`,
  ".flow": `fill:none;stroke:${palette.line2};stroke-width:1.1`,
  ".lnk": `fill:none;stroke:${palette.faint};stroke-width:1;opacity:.75`,
}

/** The figure stylesheet, scoped so no rule reaches an SVG outside a `.duck-fig` surface. */
export const figureCss = Object.entries(parts)
  .map(([part, declarations]) => `.duck-fig ${part}{${declarations}}`)
  .join("")

/** A duck-drawn figure: the pre-rendered SVG on its inset, drawn in the palette's colors. */
export function Figure({ svg }: { svg: string }) {
  return (
    <View borderRadius={8} backgroundColor={palette.paper2} padding={8}>
      <div className="duck-fig" dangerouslySetInnerHTML={{ __html: svg }} />
    </View>
  )
}
