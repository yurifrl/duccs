import { Block } from "./common"
import { Figure } from "./Figure"
import type { DiagramProps } from "./types"

/** A diagram: the pre-rendered SVG, nodes and arrows already drawn. */
export function DiagramBlock({ kind, svg }: DiagramProps) {
  return (
    <Block kind={kind} note="nodes + arrows">
      <Figure svg={svg} />
    </Block>
  )
}
