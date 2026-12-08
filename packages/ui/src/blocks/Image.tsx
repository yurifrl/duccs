import { palette } from "../theme"
import { Block } from "./common"
import { Figure } from "./Figure"
import type { ImageProps } from "./types"

/** An image: a pre-rendered inline SVG, or a picture from a URL, plus a caption. */
export function ImageBlock(props: ImageProps) {
  return (
    <Block kind="image" cap={props.caption}>
      {props.kind === "inline-svg" ? (
        props.svg ? (
          <Figure svg={props.svg} />
        ) : null
      ) : (
        <img
          src={props.url}
          alt={props.alt ?? ""}
          style={{
            width: "100%",
            display: "block",
            borderRadius: 9,
            border: `1px solid ${palette.line}`,
          }}
        />
      )}
    </Block>
  )
}
