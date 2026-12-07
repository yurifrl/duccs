import { useEffect, useRef, useState } from "react"
import { Text, View } from "tamagui"

import { Markdown } from "../marks"
import { palette } from "../theme"
import { pressable } from "./pressable"

type Mode = "write" | "preview" | "split"

/**
 * The editor a duck's prompt is written in (§3, §8). The prompt is markdown: it is written on one
 * side and read as it will be read on the other, in a field that grows with the text. `roomy` gives
 * it the space of a page; without it the editor fits a side sheet and shows one side at a time.
 */
export function PromptEditor({
  label,
  value,
  onChange,
  disabled = false,
  placeholder,
  roomy = false,
}: {
  label: string
  value: string
  onChange: (next: string) => void
  disabled?: boolean
  placeholder?: string
  roomy?: boolean
}) {
  const [mode, setMode] = useState<Mode>(roomy ? "split" : "write")
  const field = useRef<HTMLTextAreaElement | null>(null)
  const modes: Mode[] = roomy ? ["write", "split", "preview"] : ["write", "preview"]
  const words = value.trim() === "" ? 0 : value.trim().split(/\s+/).length

  // The field is as tall as its text, so the page scrolls and the prompt never does.
  useEffect(() => {
    const node = field.current
    if (node === null) return
    node.style.height = "auto"
    node.style.height = `${node.scrollHeight}px`
  }, [value, mode])

  /** Tab indents instead of leaving the field; a prompt has lists and code in it. */
  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== "Tab" || event.shiftKey) return
    event.preventDefault()
    const node = event.currentTarget
    const { selectionStart: from, selectionEnd: to } = node
    onChange(`${value.slice(0, from)}  ${value.slice(to)}`)
    requestAnimationFrame(() => node.setSelectionRange(from + 2, from + 2))
  }

  return (
    <View borderWidth={1} borderColor={palette.line2} borderRadius={11} backgroundColor={palette.card} overflow="hidden">
      <View
        flexDirection="row"
        alignItems="center"
        gap={10}
        paddingVertical={7}
        paddingHorizontal={11}
        borderBottomWidth={1}
        borderBottomColor={palette.line}
        backgroundColor={palette.paper2}
      >
        <Text fontFamily="mono" fontSize={8.5} lineHeight="12px" fontWeight="600" letterSpacing={0.94} textTransform="uppercase" color={palette.faint}>
          markdown
        </Text>
        <Text fontFamily="mono" fontSize={9} lineHeight="12px" color={palette.faint}>
          {words === 1 ? "1 word" : `${words} words`}
        </Text>
        <View flex={1} />
        <View role="tablist" aria-label={`${label} view`} flexDirection="row" borderWidth={1} borderColor={palette.line2} borderRadius={7} overflow="hidden">
          {modes.map((option) => (
            <View
              key={option}
              paddingVertical={4}
              paddingHorizontal={9}
              backgroundColor={mode === option ? palette.card : "transparent"}
              {...pressable(() => setMode(option), `${option} view`, mode === option)}
            >
              <Text fontFamily="mono" fontSize={9} lineHeight="12px" fontWeight="600" letterSpacing={0.5} textTransform="uppercase" color={mode === option ? palette.ink : palette.faint}>
                {option}
              </Text>
            </View>
          ))}
        </View>
      </View>

      <View flexDirection="row" alignItems="stretch" minHeight={roomy ? 420 : 200}>
        {mode === "preview" ? null : (
          <View flex={1} minWidth={0}>
            <textarea
              ref={field}
              aria-label={label}
              value={value}
              disabled={disabled}
              placeholder={placeholder}
              spellCheck
              onChange={(event) => onChange(event.target.value)}
              onKeyDown={onKeyDown}
              style={{
                display: "block",
                width: "100%",
                minHeight: roomy ? 420 : 200,
                boxSizing: "border-box",
                padding: roomy ? "18px 20px" : "12px 13px",
                border: 0,
                outline: "none",
                resize: "none",
                overflow: "hidden",
                background: "transparent",
                color: palette.ink,
                font: `${roomy ? 14 : 13}px/1.65 ui-monospace, "SF Mono", Menlo, Consolas, monospace`,
                tabSize: 2,
              }}
            />
          </View>
        )}
        {mode === "write" ? null : (
          <View
            flex={1}
            minWidth={0}
            paddingVertical={roomy ? 18 : 12}
            paddingHorizontal={roomy ? 22 : 13}
            borderLeftWidth={mode === "split" ? 1 : 0}
            borderLeftColor={palette.line}
            backgroundColor={mode === "split" ? palette.paper : "transparent"}
          >
            {value.trim() === "" ? (
              <Text fontSize={12.5} lineHeight="19px" color={palette.faint}>
                Nothing written yet. What you write on the left is read here the way the duck's model reads it.
              </Text>
            ) : (
              <Markdown text={value} />
            )}
          </View>
        )}
      </View>
    </View>
  )
}
