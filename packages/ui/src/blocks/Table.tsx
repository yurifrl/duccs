import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Block } from "./common"
import type { TableProps } from "./types"

/** A table: a header row and body rows, all cells strings. */
export function TableBlock({ columns, rows }: TableProps) {
  return (
    <Block kind="table">
      <View>
        <View flexDirection="row" borderBottomWidth={1} borderBottomColor={palette.line}>
          {columns.map((column, index) => (
            <Text
              key={index}
              flex={1}
              paddingHorizontal={8}
              paddingVertical={5}
              fontFamily="mono"
              fontSize={8.5}
              fontWeight="600"
              letterSpacing={0.77}
              textTransform="uppercase"
              color={palette.faint}
            >
              {column}
            </Text>
          ))}
        </View>
        {rows.map((row, rowIndex) => (
          <View
            key={rowIndex}
            flexDirection="row"
            borderTopWidth={rowIndex === 0 ? 0 : 1}
            borderTopColor={palette.line}
          >
            {row.map((cell, cellIndex) => (
              <Text
                key={cellIndex}
                flex={1}
                paddingHorizontal={8}
                paddingVertical={6}
                fontFamily="mono"
                fontSize={11}
                lineHeight="16px"
                color={cellIndex === 0 ? palette.ink : palette.slate}
              >
                {cell}
              </Text>
            ))}
          </View>
        ))}
      </View>
    </Block>
  )
}
