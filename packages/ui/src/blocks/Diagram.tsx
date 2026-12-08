import { View } from "tamagui"

import { palette } from "../theme"
import { Block } from "./common"
import type { DiagramProps } from "./types"

/** A diagram: the pre-rendered SVG, nodes and arrows already drawn. */
export function DiagramBlock({ kind, svg }: DiagramProps) {
  return (
    <Block kind={kind} note="nodes + arrows">
      <View
        borderRadius={8}
        backgroundColor={palette.paper2}
        padding={8}
      >
        <View
          dangerouslySetInnerHTML={{ __html: svg }}
          style={{ display: "block" }}
        />
      </View>
    </Block>
  )
}
