import { Dialog } from "./Dialog"
import type { DuckRowItem } from "./DuckRow"
import { DuckPicker } from "./DuckPicker"
import { pressable } from "./pressable"

/** Everything the start-a-direct-message dialog needs: your ducks, and what choosing one does. */
export type MessageDuckProps = {
  /** Every duck you have. */
  ducks: readonly DuckRowItem[]
  /** Opens the direct message with the duck chosen. */
  onMessage: (duckId: string) => void
  onClose: () => void
}

/** The start-a-direct-message dialog: one press on a duck opens the chat with it. */
export function MessageDuck({ ducks, onMessage, onClose }: MessageDuckProps) {
  return (
    <Dialog label="start a direct message" title="New direct message" onClose={onClose}>
      <DuckPicker
        ducks={ducks}
        label="ducks to message"
        press={(duck) => pressable(() => onMessage(duck.id), `message ${duck.name}`)}
        autoFocus
      />
    </Dialog>
  )
}
