import { useState } from "react"
import { Text, View } from "tamagui"
import { markedText } from "../marks"
import { palette } from "../theme"
import { Avatar, type Tint } from "./Avatar"
import { pressable } from "./pressable"

/** The dashed metadata box that opens every generated page (mock `.pg-hero`). */
const META = {
  soft: palette.paper2,
  line: palette.line,
  ink: palette.ink,
  text: palette.muted,
} as const

const KICKER = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "12.35px",
  fontWeight: "600",
  letterSpacing: 1.33,
  textTransform: "uppercase",
  color: palette.faint,
} as const

/**
 * The head of a page a duck writes (§6): who wrote it, the numbers behind it,
 * and the one line saying everything under it is regenerated.
 */
export function PageHero({
  tab,
  roomLabel,
  title,
  deck,
  owner,
  meta,
}: {
  tab: string
  /** The room's finished label, drawn as given. */
  roomLabel: string
  title: string
  deck: string
  owner: { name: string; tint: Tint }
  meta: readonly { k: string; v: string }[]
}) {
  const [folded, setFolded] = useState(false)
  return (
    <View maxWidth={900} width="100%">
      <View
        position="relative"
        gap={10}
        paddingTop={12}
        paddingHorizontal={14}
        paddingBottom={11}
        borderWidth={1}
        borderStyle="dashed"
        borderColor={META.line}
        borderRadius={9}
        backgroundColor={META.soft}
      >
        <View flexDirection="row" alignItems="center" gap={9} flexWrap="wrap" width="100%">
          <View
            width={26}
            height={26}
            borderRadius={13}
            borderWidth={1}
            borderColor={palette.line}
            overflow="hidden"
          >
            <Avatar name={owner.name} tint={owner.tint} />
          </View>
          <View gap={2} minWidth={0}>
            <Text
              fontFamily="mono"
              fontSize={11}
              lineHeight="13.75px"
              fontWeight="600"
              letterSpacing={0.22}
              color={palette.ink}
            >
              {owner.name}
            </Text>
            <Text
              fontFamily="mono"
              fontSize={8}
              lineHeight="11.2px"
              fontWeight="500"
              letterSpacing={0.8}
              textTransform="uppercase"
              color={palette.faint}
            >
              {tab} · blind
            </Text>
          </View>
          <Text
            fontFamily="mono"
            fontSize={7.5}
            lineHeight="7.5px"
            fontWeight="600"
            letterSpacing={0.9}
            textTransform="uppercase"
            color={META.ink}
            borderWidth={1}
            borderStyle="dashed"
            borderColor={META.line}
            borderRadius={4}
            paddingVertical={3}
            paddingHorizontal={5}
            backgroundColor={palette.card}
          >
            meta
          </Text>
          <View
            {...pressable(() => setFolded(!folded), folded ? "show metadata" : "fold metadata")}
            marginLeft="auto"
            flexShrink={0}
            borderWidth={1}
            borderColor={palette.line2}
            borderRadius={5}
            paddingVertical={4}
            paddingHorizontal={6}
            backgroundColor={palette.card}
          >
            <Text
              fontFamily="mono"
              fontSize={8.5}
              lineHeight="8.5px"
              fontWeight="600"
              letterSpacing={0.68}
              textTransform="uppercase"
              color={palette.faint}
            >
              {folded ? "meta +" : "fold −"}
            </Text>
          </View>
        </View>

        <View
          display={folded ? "none" : "flex"}
          flexDirection="row"
          alignItems="flex-start"
          flexWrap="wrap"
          gap={22}
          paddingTop={9}
          borderTopWidth={1}
          borderTopColor={palette.line}
        >
          {meta.map((entry) => (
            <View key={entry.k} flexDirection="column" gap={4}>
              <Text {...KICKER} fontSize={7.5} lineHeight="7.5px" letterSpacing={0.83}>
                {entry.k}
              </Text>
              <Text
                fontFamily="mono"
                fontSize={10}
                lineHeight="12px"
                fontWeight="500"
                letterSpacing={0.3}
                color={palette.muted}
              >
                {entry.v}
              </Text>
            </View>
          ))}
        </View>
      </View>

      <Text
        marginTop={9}
        fontFamily="mono"
        fontSize={8.5}
        lineHeight="19px"
        fontWeight="500"
        letterSpacing={0.51}
        textTransform="uppercase"
        color={META.text}
      >
        <Text
          fontFamily="mono"
          fontSize={8.5}
          fontWeight="600"
          color={META.ink}
          backgroundColor={palette.card}
          borderWidth={1}
          borderStyle="dashed"
          borderColor={META.line}
          borderRadius={4}
          paddingVertical={2}
          paddingHorizontal={5}
        >
          generated
        </Text>
        {`  everything below this line is written by ${owner.name} on every pass — hand edits are overwritten`}
      </Text>

      <View marginTop={20}>
        <Text {...KICKER}>
          {tab} · {roomLabel}
        </Text>
        <Text
          marginTop={9}
          maxWidth="26ch"
          fontFamily="sans"
          fontSize={26}
          lineHeight="30.2px"
          fontWeight="700"
          letterSpacing={-0.39}
          color={palette.ink}
        >
          {title}
        </Text>
        <Text marginTop={9} maxWidth="62ch" fontSize={12.5} lineHeight="20px" color={palette.muted}>
          {markedText(deck)}
        </Text>
      </View>
    </View>
  )
}
