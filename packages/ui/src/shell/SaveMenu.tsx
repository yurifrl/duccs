import type { SaveTargetInfo } from "@duck/contracts"
import { useEffect, useRef, useState } from "react"
import { Text, View, type TamaguiElement } from "tamagui"

import { palette } from "../theme"
import { pressable } from "./pressable"

export type SaveMenuProps = {
  targets: readonly SaveTargetInfo[]
  onSave: (targetId: string) => void
  label?: string
}

/**
 * The save control (§10): a chip that opens the registered save targets and
 * reports the chosen one. It writes nothing itself; the target does the write,
 * so the menu only has to be honest about what can be picked.
 */
export function SaveMenu({ targets, onSave, label = "save" }: SaveMenuProps) {
  const [open, setOpen] = useState(false)
  const root = useRef<TamaguiElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.stopPropagation()
      setOpen(false)
    }
    const onPointerDown = (event: MouseEvent) => {
      const node = root.current as HTMLElement | null
      if (node === null || !(event.target instanceof Node)) return
      if (!node.contains(event.target)) setOpen(false)
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("pointerdown", onPointerDown)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("pointerdown", onPointerDown)
    }
  }, [open])

  const choose = (targetId: string) => {
    setOpen(false)
    onSave(targetId)
  }

  return (
    <View ref={root} position="relative">
      <View
        {...pressable(() => setOpen((was) => !was), label, open)}
        flexDirection="row"
        alignItems="center"
        gap={5}
        paddingVertical={3}
        paddingHorizontal={7}
        borderWidth={1}
        borderColor={palette.line2}
        borderRadius={6}
        backgroundColor={palette.card}
      >
        <Text
          fontFamily="mono"
          fontSize={11}
          lineHeight="13px"
          fontWeight="600"
          letterSpacing={0.44}
          textTransform="uppercase"
          color={palette.muted}
        >
          {label}
        </Text>
        <Text fontFamily="mono" fontSize={8} lineHeight="10px" color={palette.faint}>
          {"▼"}
        </Text>
      </View>

      {open ? (
        <View
          role="menu"
          aria-label="save targets"
          position="absolute"
          top={26}
          left={0}
          zIndex={30}
          minWidth={188}
          paddingVertical={5}
          borderWidth={1}
          borderColor={palette.line2}
          borderRadius={8}
          backgroundColor={palette.card}
          shadowColor={palette.dockShadow}
          shadowRadius={22}
          shadowOffset={{ width: 0, height: 12 }}
          shadowOpacity={0.18}
        >
          {targets.length === 0 ? (
            <Text
              paddingVertical={7}
              paddingHorizontal={10}
              fontFamily="mono"
              fontSize={10}
              lineHeight="13px"
              color={palette.faint}
            >
              no save targets
            </Text>
          ) : (
            targets.map((target) => (
              <View
                key={target.id}
                {...pressable(() => choose(target.id), `save to ${target.name}`)}
                role="menuitem"
                paddingVertical={7}
                paddingHorizontal={10}
              >
                <Text fontFamily="mono" fontSize={11} lineHeight="14px" color={palette.ink}>
                  {target.name}
                </Text>
                <Text fontFamily="mono" fontSize={8.5} lineHeight="11px" letterSpacing={0.34} color={palette.faint}>
                  {target.id}
                </Text>
              </View>
            ))
          )}
        </View>
      ) : null}
    </View>
  )
}
