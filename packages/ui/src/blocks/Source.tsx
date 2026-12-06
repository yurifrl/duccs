import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Block } from "./common"
import type { SourceProps } from "./types"

/** A source: where a claim came from, the quote itself, and how to reach it. */
export function SourceBlock({ domain, path, url, head, quote, code, foot }: SourceProps) {
  return (
    <Block kind="source">
      <View
        borderWidth={1}
        borderColor={palette.line}
        borderRadius={10}
        overflow="hidden"
        backgroundColor={palette.codeBg}
      >
        <View
          flexDirection="row"
          alignItems="center"
          gap={9}
          paddingVertical={9}
          paddingHorizontal={12}
          borderBottomWidth={1}
          borderBottomColor={palette.line}
          backgroundColor={palette.card}
        >
          <View
            width={20}
            height={20}
            borderRadius={6}
            alignItems="center"
            justifyContent="center"
            backgroundColor={palette.datSoft}
          >
            <Text
              fontFamily="mono"
              fontSize={8.5}
              lineHeight="8.5px"
              fontWeight="700"
              color={palette.dat}
            >
              {domain.slice(0, 2).toUpperCase()}
            </Text>
          </View>
          <View minWidth={0} flexShrink={1} flexDirection="row" alignItems="baseline" gap={7} flexWrap="wrap">
            <Text
              fontFamily="mono"
              fontSize={11}
              lineHeight="11px"
              fontWeight="600"
              letterSpacing={0.22}
              color={palette.ink}
            >
              {domain}
            </Text>
            {path ? (
              <Text
                numberOfLines={1}
                fontFamily="mono"
                fontSize={9}
                lineHeight="11.7px"
                color={palette.faint}
              >
                {path}
              </Text>
            ) : null}
          </View>
          <Text
            marginLeft="auto"
            fontFamily="mono"
            fontSize={7.5}
            lineHeight="7.5px"
            fontWeight="600"
            letterSpacing={0.75}
            textTransform="uppercase"
            color={palette.accentDark}
            backgroundColor={palette.accentSoft}
            borderWidth={1}
            borderColor={palette.accentLine}
            borderRadius={4}
            paddingVertical={3}
            paddingHorizontal={5}
          >
            source
          </Text>
        </View>
        <View
          paddingTop={12}
          paddingBottom={13}
          paddingHorizontal={14}
          borderLeftWidth={2}
          borderLeftColor={palette.accentLine}
          backgroundColor={palette.card}
        >
          {head ? (
            <Text
              marginBottom={7}
              fontFamily="mono"
              fontSize={9}
              lineHeight="9px"
              letterSpacing={0.9}
              textTransform="uppercase"
              color={palette.faint}
            >
              {head}
            </Text>
          ) : null}
          <Text
            fontFamily="serif"
            fontSize={14.5}
            lineHeight="23.49px"
            color="#3f3a32"
          >
            {quote}
          </Text>
          {code ? (
            <View
              marginTop={11}
              backgroundColor="#f5f2ea"
              borderWidth={1}
              borderColor={palette.line}
              borderRadius={7}
              paddingVertical={9}
              paddingHorizontal={11}
              overflow="hidden"
            >
              <Text
                fontFamily="mono"
                fontSize={11.5}
                lineHeight="19.55px"
                color={palette.ink}
                whiteSpace="pre"
              >
                {code.join("\n")}
              </Text>
            </View>
          ) : null}
        </View>
        <View
          flexDirection="row"
          alignItems="center"
          gap={12}
          paddingVertical={8}
          paddingHorizontal={12}
          borderTopWidth={1}
          borderTopColor={palette.line}
          backgroundColor={palette.card}
        >
          {foot ? (
            <Text
              fontFamily="mono"
              fontSize={8.5}
              lineHeight="11.9px"
              letterSpacing={0.34}
              fontWeight="500"
              color={palette.faint}
            >
              {foot}
            </Text>
          ) : null}
          <Text
            marginLeft="auto"
            maxWidth="48%"
            numberOfLines={1}
            fontFamily="mono"
            fontSize={8.5}
            lineHeight="11.9px"
            letterSpacing={0.34}
            fontWeight="500"
            color={palette.accentDark}
          >
            {url}
          </Text>
        </View>
      </View>
    </Block>
  )
}
