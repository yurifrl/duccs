import { View } from "tamagui"

import { palette } from "../theme"
import { Block } from "./common"
import type { ImageProps } from "./types"

/** An image: a pre-rendered inline SVG, or a picture from a URL, plus a caption. */
export function ImageBlock(props: ImageProps) {
  return (
    <Block kind="image" cap={props.caption}>
      {props.kind === "inline-svg" ? (
        props.svg ? (
          <View
            borderRadius={9}
            borderWidth={1}
            borderColor={palette.line}
            backgroundColor={palette.card}
            padding={8}
          >
            <View
              dangerouslySetInnerHTML={{ __html: props.svg }}
              style={{ display: "block" }}
            />
          </View>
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
