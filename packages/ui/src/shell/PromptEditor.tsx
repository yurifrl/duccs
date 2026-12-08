import { useEffect, useRef, useState } from "react"
import { Text, View } from "tamagui"

import { Markdown } from "../marks"
import { palette } from "../theme"

/**
 * The editor markdown is written in (§3, §8): a duck's prompt, a memory. While the field has
 * focus it is the text as typed; out of focus it is that text rendered, the way it will be read.
 * There is no preview to switch to: leaving the field is the preview. The field grows with its
 * text, and `roomy` gives it the space of a page.
 */
export function PromptEditor({
  label,
  value,
  onChange,
  disabled = false,
  placeholder,
  roomy = false,
  minHeight = roomy ? 420 : 200,
  autoFocus = false,
}: {
  label: string
  value: string
  onChange: (next: string) => void
  disabled?: boolean
  placeholder?: string
  roomy?: boolean
  /** The least room the field takes, for a text that is a line rather than a page. */
  minHeight?: number
  /** Opens with the cursor in the field, for an editor that appears because it was asked for. */
  autoFocus?: boolean
}) {
  const [focused, setFocused] = useState(autoFocus)
  const field = useRef<HTMLTextAreaElement | null>(null)
  const words = value.trim() === "" ? 0 : value.trim().split(/\s+/).length
  /** An empty field stays a field, so its placeholder shows and a click lands in it. */
  const writing = !disabled && (focused || value.trim() === "")

  // The field is as tall as its text, so the page scrolls and the text never does.
  useEffect(() => {
    const node = field.current
    if (node === null) return
    node.style.height = "auto"
    node.style.height = `${node.scrollHeight}px`
  }, [value, writing])

  // Opening the rendered text puts the cursor at its end, where the next word goes.
  useEffect(() => {
    const node = field.current
    if (!focused || node === null || document.activeElement === node) return
    node.focus()
    node.setSelectionRange(node.value.length, node.value.length)
  }, [focused])

  /** Tab indents instead of leaving the field; markdown has lists and code in it. */
  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== "Tab" || event.shiftKey) return
    event.preventDefault()
    const node = event.currentTarget
    const { selectionStart: from, selectionEnd: to } = node
    onChange(`${value.slice(0, from)}  ${value.slice(to)}`)
    requestAnimationFrame(() => node.setSelectionRange(from + 2, from + 2))
  }

  const padding = roomy ? "18px 20px" : "12px 13px"

  return (
    <View
      borderWidth={1}
      borderColor={focused ? palette.accentLine : palette.line2}
      borderRadius={11}
      backgroundColor={palette.card}
      overflow="hidden"
    >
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
        {disabled ? null : (
          <Text fontFamily="mono" fontSize={9} lineHeight="12px" color={palette.faint}>
            {writing ? "editing" : "click to edit"}
          </Text>
        )}
      </View>

      {writing ? (
        <textarea
          ref={field}
          aria-label={label}
          value={value}
          placeholder={placeholder}
          spellCheck
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={{
            display: "block",
            width: "100%",
            minHeight,
            boxSizing: "border-box",
            padding,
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
      ) : (
        // The rendered text is the same field at rest: focus or a click opens it for writing.
        <div
          role="textbox"
          aria-label={label}
          aria-multiline
          aria-readonly
          aria-disabled={disabled}
          tabIndex={disabled ? -1 : 0}
          onFocus={() => {
            if (!disabled) setFocused(true)
          }}
          style={{ minHeight, boxSizing: "border-box", padding, cursor: disabled ? "default" : "text" }}
        >
          <Markdown text={value} />
        </div>
      )}
    </View>
  )
}
