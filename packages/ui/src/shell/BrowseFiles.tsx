import { Text, View } from "tamagui"

import { palette } from "../theme"
import { pressable } from "./pressable"

/**
 * The control that asks the core to open the machine's own file dialog (§2, §7).
 * The dialog is the person's, not the page's: the press sends `files.pick` and
 * the paths come back through the core, so the same control works in the dock
 * and on the files page. While one dialog is open the chip reads as busy and a
 * second press does nothing.
 */
export function BrowseFiles({ busy, onPick }: { busy: boolean; onPick: () => void }) {
  return (
    <View
      {...pressable(
        () => {
          if (busy) return
          onPick()
        },
        busy ? "the file dialog is open" : "browse for files",
      )}
      borderWidth={1}
      borderColor={palette.line2}
      borderRadius={5}
      backgroundColor={palette.card}
      paddingVertical={5}
      paddingHorizontal={7}
      opacity={busy ? 0.55 : 1}
    >
      <Text
        fontFamily="mono"
        fontSize={8.5}
        lineHeight="8.5px"
        fontWeight="600"
        letterSpacing={0.68}
        textTransform="uppercase"
        color={palette.slate}
      >
        {busy ? "opening…" : "browse…"}
      </Text>
    </View>
  )
}
