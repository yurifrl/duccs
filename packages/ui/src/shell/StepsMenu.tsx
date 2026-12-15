import type { TurnStep } from "@duck/contracts"
import { useState } from "react"
import { Text, View } from "tamagui"

import { palette } from "../theme"
import { pressable } from "./pressable"
import { useDropdown } from "./useDropdown"

export type StepsMenuProps = {
  /** Reads the steps of this message's turn; asked each time the card opens. */
  load: () => Promise<readonly TurnStep[]>
}

const CAPS = {
  fontFamily: "mono",
  fontSize: 9,
  lineHeight: "10.8px",
  fontWeight: "500",
  letterSpacing: 0.54,
  textTransform: "uppercase",
  color: palette.faint,
} as const

/**
 * The "…" on a duck's message (§8): a card under it with what the duck thought and the tools it
 * called to write the message, each call with its result and how long it ran.
 */
export function StepsMenu({ load }: StepsMenuProps) {
  const { open, setOpen, root } = useDropdown()
  const [steps, setSteps] = useState<readonly TurnStep[] | undefined>(undefined)

  const toggle = () => {
    const next = !open
    setOpen(next)
    if (!next) return
    setSteps(undefined)
    void load().then(setSteps, () => setSteps([]))
  }

  const thoughts = (steps ?? []).filter((step) => step.kind === "thinking")
  const calls = (steps ?? []).filter((step) => step.kind === "tool")

  return (
    <View ref={root} position="relative">
      <View
        {...pressable(toggle, "how this was written", open)}
        borderWidth={1}
        borderColor={open ? palette.accentLine : "transparent"}
        backgroundColor={open ? palette.accentSoft : "transparent"}
        borderRadius={6}
        paddingVertical={3}
        paddingHorizontal={6}
      >
        <Text {...CAPS} color={open ? palette.accentDark : palette.faint}>
          •••
        </Text>
      </View>

      {open ? (
        <View
          role="dialog"
          aria-label="how this was written"
          position="absolute"
          top={24}
          left={0}
          zIndex={30}
          width={440}
          maxHeight={420}
          overflow="scroll"
          paddingVertical={12}
          paddingHorizontal={14}
          borderWidth={1}
          borderColor={palette.line2}
          borderRadius={8}
          backgroundColor={palette.paper}
          shadowColor={palette.dockShadow}
          shadowRadius={22}
          shadowOffset={{ width: 0, height: 12 }}
          shadowOpacity={0.18}
        >
          {steps === undefined ? (
            <Text {...CAPS}>reading…</Text>
          ) : steps.length === 0 ? (
            <Text {...CAPS}>no thinking or tool calls were recorded</Text>
          ) : (
            <>
              {thoughts.length === 0 ? null : (
                <>
                  <Text {...CAPS} marginBottom={6}>
                    thinking
                  </Text>
                  {thoughts.map((step, index) => (
                    <Text
                      key={index}
                      fontFamily="sans"
                      fontSize={12.5}
                      lineHeight="19px"
                      fontStyle="italic"
                      color={palette.slate}
                      marginBottom={8}
                      whiteSpace="pre-wrap"
                    >
                      {step.text}
                    </Text>
                  ))}
                </>
              )}
              {calls.length === 0 ? null : (
                <>
                  <Text {...CAPS} marginTop={thoughts.length === 0 ? 0 : 4} marginBottom={4}>
                    tool calls · {calls.length}
                  </Text>
                  {calls.map((step, index) => (
                    <View
                      key={index}
                      flexDirection="row"
                      gap={10}
                      paddingVertical={6}
                      borderTopWidth={1}
                      borderTopColor={palette.line}
                    >
                      <View flex={1} minWidth={0}>
                        <Text fontFamily="mono" fontSize={11} lineHeight="17px" color={palette.ink}>
                          <Text fontFamily="mono" fontWeight="600">
                            {step.name}
                          </Text>
                          <Text fontFamily="mono" color={palette.faint}>
                            {"  "}
                            {step.args}
                          </Text>
                        </Text>
                        {step.output === undefined ? null : (
                          <Text
                            fontFamily="mono"
                            fontSize={11}
                            lineHeight="17px"
                            color={palette.faint}
                            numberOfLines={4}
                          >
                            {step.output}
                          </Text>
                        )}
                      </View>
                      {step.durationMs === undefined ? null : (
                        <Text {...CAPS} paddingTop={4}>
                          {Math.round(step.durationMs)} ms
                        </Text>
                      )}
                    </View>
                  ))}
                </>
              )}
            </>
          )}
        </View>
      ) : null}
    </View>
  )
}
