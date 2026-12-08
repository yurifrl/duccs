import { useEffect, useId, useRef, useState } from "react"
import { Text, View, type TamaguiElement } from "tamagui"

import { currentMode, FAMILY, type Mode, modes, palette } from "../theme"
import { pressable } from "../shell/pressable"
import { Block } from "./common"
import type { MermaidProps } from "./types"

/**
 * The mermaid theme, drawn from the one palette: every diagram the room shows
 * reads as the same paper as the text around it (§6).
 */
const themeFor = (mode: Mode) => {
  const colors = modes[mode]
  return {
    background: colors.codeBg,
    primaryColor: colors.accentSoft,
    primaryTextColor: colors.ink,
    primaryBorderColor: colors.accentLine,
    secondaryColor: colors.youSoft,
    tertiaryColor: colors.card,
    lineColor: colors.muted,
    textColor: colors.slate,
    mainBkg: colors.accentSoft,
    nodeBorder: colors.accentLine,
    clusterBkg: colors.paper2,
    clusterBorder: colors.line2,
    edgeLabelBackground: colors.codeBg,
    fontFamily: FAMILY.sans,
    fontSize: "13px",
  } as const
}

/**
 * One parser and one renderer for the whole app: `mermaid` is a lazy chunk (§6).
 * `suppressErrorRendering` keeps a failure inside the block that asked: without
 * it mermaid draws its own "Syntax error" graphic into `document.body` and
 * leaves it there, over the whole app. With it, `render` cleans up and rejects.
 */
let loading: Promise<typeof import("mermaid").default> | undefined

function mermaidOnce() {
  loading ??= import("mermaid").then((module) => {
    const mermaid = module.default
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      theme: "base",
      themeVariables: themeFor(currentMode()),
      flowchart: { htmlLabels: false, curve: "basis" },
      sequence: { mirrorActors: false },
    })
    return mermaid
  })
  return loading
}

let renders = 0

/**
 * Mermaid source, drawn when the library says it can be. A parse error leaves
 * the source and the reason on screen instead of a blank frame, and the source
 * is always one click away (§6).
 */
export function MermaidBlock({ source }: MermaidProps) {
  const host = useRef<TamaguiElement | null>(null)
  const [drawn, setDrawn] = useState(false)
  const [failure, setFailure] = useState<string>()
  const [showSource, setShowSource] = useState(false)
  const seed = useId().replace(/[^a-zA-Z0-9_-]/g, "")

  useEffect(() => {
    let dropped = false
    setDrawn(false)
    setFailure(undefined)
    void mermaidOnce()
      .then((mermaid) => mermaid.render(`mermaid-${seed}-${++renders}`, source))
      .then(({ svg }) => {
        if (dropped) return
        const parsed = new DOMParser().parseFromString(svg, "image/svg+xml")
        const element = parsed.documentElement
        if (element.nodeName !== "svg") throw new Error("mermaid returned no svg")
        const node = document.importNode(element, true)
        node.removeAttribute("height")
        node.setAttribute("width", "100%")
        const target = host.current as HTMLElement | null
        target?.replaceChildren(node)
        setDrawn(true)
      })
      .catch((error: unknown) => {
        if (dropped) return
        setFailure(error instanceof Error ? error.message.split("\n")[0] : "mermaid could not draw it")
      })
    return () => {
      dropped = true
    }
  }, [source, seed])

  const body = showSource || failure !== undefined

  return (
    <Block
      kind="mermaid"
      note={failure === undefined ? (showSource ? "source" : "diagram") : "source · could not draw"}
    >
      <View
        flexDirection="row"
        alignItems="center"
        justifyContent="space-between"
        paddingBottom={9}
      >
        <Text fontFamily="mono" fontSize={9} lineHeight="9px" color={palette.faint}>
          {failure === undefined ? "mermaid" : failure}
        </Text>
        <View {...pressable(() => setShowSource(!showSource), showSource ? "view diagram" : "view source")} flexDirection="row" alignItems="center" gap={7}>
          <Text
            fontFamily="mono"
            fontSize={9}
            lineHeight="9px"
            fontWeight="600"
            letterSpacing={0.9}
            textTransform="uppercase"
            color={palette.muted}
          >
            {showSource ? "view diagram" : "view source"}
          </Text>
          <Text
            fontSize={12}
            lineHeight="12px"
            fontWeight="600"
            letterSpacing={0.9}
            color={palette.faint}
            transform={showSource ? "rotate(45deg)" : "none"}
          >
            +
          </Text>
        </View>
      </View>

      <View display={body ? "none" : "block"} justifyContent="center" minHeight={60}>
        <View ref={host} />
        {drawn ? null : (
          <Text fontFamily="mono" fontSize={9.5} color={palette.faint}>
            drawing…
          </Text>
        )}
      </View>

      <View display={body ? "block" : "none"}>
        <Text
          display="block"
          fontFamily="mono"
          fontSize={11.5}
          lineHeight="19.6px"
          color={palette.ink}
          whiteSpace="pre"
        >
          {source}
        </Text>
      </View>
    </Block>
  )
}
