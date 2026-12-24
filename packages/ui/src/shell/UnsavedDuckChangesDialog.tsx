import { Text, View } from "tamagui"

import { palette } from "../theme"
import { pressable } from "./pressable"

export type UnsavedDuckChangesDialogProps = {
  /** Starts the save the editor owns; this dialog only asks which leave action to take. */
  onSave: () => void
  /** Leaves the editor and deliberately drops the draft. */
  onDiscard: () => void
  /** Returns to the open editor without changing its draft. */
  onKeepEditing: () => void
  /** A new duck needs a name before the editor can persist it. */
  canSave: boolean
  busy: boolean
}

/**
 * The decision that protects a duck draft when its editor is left. The editor owns its draft and
 * persistence; this component owns only the accessible, three-way question.
 */
export function UnsavedDuckChangesDialog({
  onSave,
  onDiscard,
  onKeepEditing,
  canSave,
  busy,
}: UnsavedDuckChangesDialogProps) {
  return (
    <View
      position="fixed"
      top={0}
      right={0}
      bottom={0}
      left={0}
      zIndex={60}
      alignItems="center"
      justifyContent="center"
      padding={16}
      backgroundColor="rgba(0,0,0,0.6)"
      onClick={() => {
        if (!busy) onKeepEditing()
      }}
    >
      <View
        role="dialog"
        aria-modal
        aria-label="save changes before leaving"
        width={400}
        maxWidth="100%"
        backgroundColor={palette.paper2}
        borderWidth={1}
        borderColor={palette.line}
        borderRadius={12}
        overflow="hidden"
        boxShadow={`0 24px 70px -20px ${palette.dockShadow}`}
        onClick={(event) => event.stopPropagation()}
      >
        <View padding={20} gap={8}>
          <Text fontFamily="sans" fontSize={16} lineHeight="22px" fontWeight="600" color={palette.ink}>
            Save changes before leaving?
          </Text>
          <Text fontSize={12} lineHeight="18px" color={palette.muted}>
            Your edits to this duck have not been saved.
          </Text>
        </View>
        <View
          flexDirection="row"
          justifyContent="flex-end"
          gap={8}
          padding={14}
          borderTopWidth={1}
          borderTopColor={palette.line}
          backgroundColor={palette.card}
        >
          <DialogButton label="keep editing" onPress={onKeepEditing} disabled={busy} />
          <DialogButton label="don't save" onPress={onDiscard} disabled={busy} />
          <DialogButton label="save" primary onPress={onSave} disabled={busy || !canSave} />
        </View>
      </View>
    </View>
  )
}

function DialogButton({
  label,
  primary = false,
  onPress,
  disabled,
}: {
  label: string
  primary?: boolean
  onPress: () => void
  disabled: boolean
}) {
  return (
    <View
      {...pressable(
        () => {
          if (!disabled) onPress()
        },
        label,
      )}
      aria-disabled={disabled}
      opacity={disabled ? 0.5 : 1}
      paddingVertical={7}
      paddingHorizontal={11}
      borderRadius={7}
      borderWidth={1}
      borderColor={primary ? palette.accent : palette.line2}
      backgroundColor={primary ? palette.accent : palette.card}
    >
      <Text
        fontFamily="mono"
        fontSize={10}
        lineHeight="10px"
        fontWeight="600"
        letterSpacing={0.6}
        textTransform="uppercase"
        color={primary ? palette.sendOn : palette.muted}
      >
        {label}
      </Text>
    </View>
  )
}
