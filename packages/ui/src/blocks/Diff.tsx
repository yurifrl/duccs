import { useState } from "react"
import { Text, View } from "tamagui"

import { palette } from "../theme"
import { pressable } from "../shell/pressable"
import { Block } from "./common"
import type { DiffProps } from "./types"

const LINE_COLOR = {
  hunk: palette.faint,
  ctx: "#5a5449",
  add: "#245b3c",
  del: "#8d3f33",
} as const

const LINE_BACKGROUND = {
  hunk: undefined,
  ctx: undefined,
  add: "#e9f2ea",
  del: "#f8ece9",
} as const

/**
 * The edit card (§6): what changed, where, and — behind one press — the diff,
 * one row per hunk, context and changed line. The rows stay in the document and
 * are hidden by display, so the card keeps its content for a reader that opens it. The stat splits into its two
 * counts so the additions and the deletions carry their own colour.
 */
export function DiffBlock({ data, framed = true }: { data: DiffProps; framed?: boolean }) {
  const [open, setOpen] = useState(false)
  const [added = "", removed = ""] = data.stat.trim().split(/\s+/)
  const content = (
    <>
      <Text
        marginTop={7}
        fontFamily="serif"
        fontSize={18}
        lineHeight="23.4px"
        fontWeight="500"
        letterSpacing={-0.09}
        color={palette.ink}
      >
        {data.title}
      </Text>
      {data.blurb === undefined ? null : (
        <Text
          marginTop={6}
          fontFamily="sans"
          fontSize={12.5}
          lineHeight="19.375px"
          maxWidth="66ch"
          color={palette.muted}
        >
          {data.blurb}
        </Text>
      )}
      <View marginTop={12} borderWidth={0} borderTopWidth={1} borderStyle="dashed" borderColor={palette.line} paddingTop={9}>
        <View
          {...pressable(() => setOpen(!open), open ? "hide diff" : "view diff")}
          flexDirection="row"
          alignItems="center"
          gap={9}
          borderRadius={5}
        >
          <Text fontFamily="mono" fontSize={10} lineHeight="10px" fontWeight="500" letterSpacing={0.2} color={palette.slate}>
            {data.file}
          </Text>
          <View flexDirection="row" gap={6}>
            <Text fontFamily="mono" fontSize={9.5} lineHeight="9.5px" fontWeight="700" color="#2b6b45">
              {added}
            </Text>
            <Text fontFamily="mono" fontSize={9.5} lineHeight="9.5px" fontWeight="700" color="#9a4437">
              {removed}
            </Text>
          </View>
          <View marginLeft="auto" flexDirection="row" alignItems="center" gap={7}>
            <Text
              fontFamily="mono"
              fontSize={9}
              lineHeight="9px"
              fontWeight="600"
              letterSpacing={0.9}
              textTransform="uppercase"
              color={palette.muted}
            >
              {open ? "hide diff" : "view diff"}
            </Text>
            <Text
              fontSize={12}
              lineHeight="12px"
              fontWeight="600"
              letterSpacing={0.9}
              color={palette.faint}
              transform={open ? "rotate(45deg)" : "none"}
            >
              +
            </Text>
          </View>
        </View>

        <View
          display={open ? "block" : "none"}
          marginTop={10}
          marginBottom={2}
          paddingVertical={8}
          backgroundColor="#fbf9f3"
          borderWidth={1}
          borderColor={palette.line}
          borderRadius={8}
          overflow="hidden"
        >
          {data.hunks.map((hunk, index) => (
            <Text
              key={index}
              display="block"
              paddingHorizontal={12}
              paddingVertical={hunk.kind === "hunk" ? 2 : 0}
              fontFamily="mono"
              fontSize={11}
              lineHeight="18.15px"
              whiteSpace="pre"
              color={LINE_COLOR[hunk.kind]}
              backgroundColor={LINE_BACKGROUND[hunk.kind]}
            >
              {hunk.text}
            </Text>
          ))}
        </View>
      </View>
    </>
  )
  return framed ? (
    <Block kind="edit" note={data.file}>
      {content}
    </Block>
  ) : (
    <View
      backgroundColor={palette.card}
      borderWidth={1}
      borderColor={palette.line}
      borderRadius={13}
      paddingTop={14}
      paddingBottom={12}
      paddingHorizontal={16}
      boxShadow="0 1px 0 rgba(33,29,22,0.02)"
    >
      {content}
    </View>
  )
}
