import { applyChoice, composerKey, composerMenu, hasMessage, type MentionDuck, type MenuItem } from "@duck/client/composer"
import type { ComposerRef } from "@duck/contracts"
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Text, TextArea, View, type TamaguiElement } from "tamagui"

import { palette } from "../theme"
import { pressable } from "./pressable"
import { shortPath } from "./short-path"

export type { MentionDuck, ComposerRef }

/** How tall the field grows with its text before the rest scrolls inside it. */
const MAX_FIELD_HEIGHT = 150

/** Preserve the scroll position when a long draft is already at the height limit. */
function fitDraft(field: HTMLTextAreaElement) {
  if (!field.value) {
    field.style.height = ""
    field.scrollTop = 0
    return
  }
  const scrolled = field.scrollTop
  field.style.height = "auto"
  field.style.height = `${Math.min(field.scrollHeight, MAX_FIELD_HEIGHT)}px`
  field.scrollTop = scrolled
}

/**
 * The input bar (§6). The text and the refs are the caller's; sending is the
 * caller's command. Typing `@` offers the room's ducks, `/files` offers the
 * room's files, and either pick becomes a ref on the posted message.
 */
export function Composer({
  value,
  onChange,
  onSend,
  label = "message",
  placeholder,
  hint,
  disabled,
  ducks = [],
  files = [],
  refs = [],
  onRefsChange,
  onOpenFiles,
  /** The home folder the core named, so a file ref reads as `~/…` (§7). */
  home,
  status,
}: {
  /** The text as the caller holds it. */
  value: string
  onChange: (next: string) => void
  onSend: () => void
  /** What is being written, so a screen reader can tell two open composers apart. */
  label?: string
  placeholder: string
  hint: string
  disabled?: boolean
  ducks?: readonly MentionDuck[]
  files?: readonly string[]
  refs?: readonly ComposerRef[]
  onRefsChange?: (next: ComposerRef[]) => void
  /** Opens the files view; absent, the `/files` command only lists files to attach. */
  onOpenFiles?: () => void
  home?: string
  /** What is happening in the channel right now, kept in view over the input: who is thinking. */
  status?: ReactNode
}) {
  const area = useRef<TamaguiElement | null>(null)
  const [caret, setCaret] = useState(0)
  /** The DOM textarea Tamagui renders; caret work needs the element itself. */
  const box = () => area.current as HTMLTextAreaElement | null
  const [active, setActive] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const canSend = !disabled && hasMessage(value, refs)

  useLayoutEffect(() => {
    const field = box()
    if (field) fitDraft(field)
  }, [value])

  // Moving a pane can wrap the same text over several more lines.
  useLayoutEffect(() => {
    const field = box()
    if (!field || typeof ResizeObserver === "undefined") return
    let width = 0
    const observer = new ResizeObserver(([entry]) => {
      const next = entry?.contentRect.width ?? 0
      if (width === next) return
      width = next
      if (width) fitDraft(field)
    })
    observer.observe(field)
    return () => observer.disconnect()
  }, [])

  const opensFiles = onOpenFiles !== undefined
  const menu = useMemo(() => disabled || dismissed ? undefined
    : composerMenu(value, caret, ducks, files, path => shortPath(path, home), opensFiles),
  [value, caret, ducks, files, disabled, dismissed, home, opensFiles])

  const shown = menu && menu.items.length > 0 ? menu : undefined
  const at = shown ? Math.min(active, shown.items.length - 1) : 0

  function change(text: string) {
    onChange(text)
    setCaret(box()?.selectionStart ?? text.length)
    setActive(0)
    setDismissed(false)
  }

  function pick(item: MenuItem) {
    if (!shown) return
    const next = applyChoice(value, refs, shown, item)
    setDismissed(true)
    onChange(next.text)
    setCaret(next.caret)
    if ("refs" in next) onRefsChange?.(next.refs)
    if (next.openFiles) return onOpenFiles?.()
    const element = box()
    requestAnimationFrame(() => {
      element?.focus()
      element?.setSelectionRange(next.caret, next.caret)
    })
  }

  function dropRef(index: number) {
    onRefsChange?.(refs.filter((_, position) => position !== index))
  }

  return (
    <View
      position="sticky"
      bottom={0}
      zIndex={8}
      width="100%"
      maxWidth={900}
      marginHorizontal="auto"
      paddingTop={status === undefined ? 14 : 4}
      paddingBottom={12}
      style={{
        background: palette.paper,
      }}
    >
      {status ?? null}

      <View
        display="grid"
        gridTemplateColumns="minmax(0,1fr) auto"
        gap={12}
        alignItems="center"
        backgroundColor={palette.card}
        borderRadius={10}
        borderWidth={1}
        borderColor={palette.line2}
        paddingTop={9}
        paddingBottom={9}
        paddingLeft={12}
        paddingRight={9}
      >
        <View minWidth={0} position="relative">
          {refs.length === 0 ? null : (
            <View flexDirection="row" flexWrap="wrap" gap={6} paddingTop={2} paddingBottom={6}>
              {refs.map((ref, index) => (
                <View
                  key={`${ref.kind}:${ref.id}`}
                  maxWidth="100%"
                  minWidth={0}
                  flexDirection="row"
                  alignItems="center"
                  gap={5}
                  paddingVertical={3}
                  paddingHorizontal={7}
                  borderWidth={1}
                  borderColor={palette.line}
                  backgroundColor={palette.paper2}
                  borderRadius={6}
                >
                  <Text
                    fontFamily="sans"
                    fontSize={7.5}
                    lineHeight="7.5px"
                    fontWeight="600"
                    letterSpacing={0.6}
                    textTransform="uppercase"
                    color={ref.kind === "duck" ? palette.syn : palette.faint}
                  >
                    {ref.kind === "duck" ? "@" : "file"}
                  </Text>
                  <Text
                    fontFamily="sans"
                    fontSize={11}
                    lineHeight="14px"
                    flexShrink={1}
                    minWidth={0}
                    numberOfLines={1}
                    fontWeight="500"
                    color={ref.kind === "duck" ? palette.syn : palette.slate}
                  >
                    {ref.kind === "duck" ? ref.id : ref.id.split("/").at(-1)}
                  </Text>
                  <View
                    {...pressable(() => dropRef(index), `remove ${ref.id}`)}
                    flexShrink={0}
                    width={16}
                    height={16}
                    borderRadius={4}
                    alignItems="center"
                    justifyContent="center"
                    cursor="pointer"
                  >
                    <Text fontSize={11} lineHeight="11px" color={palette.faint}>
                      ×
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          )}

          <TextArea
            ref={area}
            aria-label={label}
            aria-description={hint}
            value={value}
            onChangeText={change}
            placeholder={placeholder}
            rows={1}
            disabled={disabled}
            fontFamily="sans"
            fontSize={13}
            lineHeight="20.15px"
            paddingTop={2}
            paddingBottom={2}
            paddingHorizontal={0}
            backgroundColor="transparent"
            borderWidth={0}
            color={palette.ink}
            minHeight={22}
            maxHeight={MAX_FIELD_HEIGHT}
            style={{ resize: "none", outline: "none" }}
            onKeyDown={(event: { key: string; shiftKey: boolean; preventDefault: () => void }) => {
              const action = composerKey(event.key, event.shiftKey, at, shown?.items.length ?? 0)
              if (!action) return
              event.preventDefault()
              if (typeof action === "object") setActive(action.move)
              else if (action === "dismiss") setDismissed(true)
              else if (action === "pick" && shown) pick(shown.items[at])
              else if (action === "send" && canSend) onSend()
            }}
          />

          {shown ? (
            <View
              position="absolute"
              left={0}
              bottom="calc(100% + 10px)"
              width="min(360px, 90vw)"
              backgroundColor={palette.railBg}
              borderWidth={1}
              borderColor={palette.line2}
              borderRadius={12}
              padding={5}
              zIndex={35}
              maxHeight={280}
              overflow="auto"
              style={{ boxShadow: "0 22px 45px -22px rgba(0,0,0,0.5)" }}
            >
              <Text
                marginTop={6}
                marginBottom={3}
                marginHorizontal={7}
                fontFamily="sans"
                fontSize={8}
                lineHeight="8px"
                fontWeight="600"
                letterSpacing={0.96}
                textTransform="uppercase"
                color={palette.faint}
              >
                {shown.title}
              </Text>
              {shown.items.map((item, index) => (
                <View
                  key={`${item.kind}:${item.id}`}
                  {...pressable(() => pick(item), `${item.label} ${item.desc}`)}
                  flexDirection="row"
                  alignItems="center"
                  gap={9}
                  paddingVertical={6}
                  paddingHorizontal={7}
                  borderRadius={7}
                  backgroundColor={index === at ? palette.sendOff : "transparent"}
                  cursor="pointer"
                >
                  <View
                    minWidth={26}
                    height={17}
                    alignItems="center"
                    justifyContent="center"
                    borderWidth={1}
                    borderColor={palette.line}
                    borderRadius={4}
                    backgroundColor={palette.card}
                    paddingHorizontal={3}
                  >
                    <Text
                      fontFamily="sans"
                      fontSize={7.5}
                      lineHeight="7.5px"
                      fontWeight="600"
                      letterSpacing={0.45}
                      textTransform="uppercase"
                      color={palette.faint}
                    >
                      {item.kind === "duck" ? "@" : item.kind === "cmd" ? "/" : "file"}
                    </Text>
                  </View>
                  <Text
                    fontFamily="sans"
                    fontSize={11.5}
                    lineHeight="14px"
                    fontWeight="600"
                    color={palette.ink}
                  >
                    {item.label}
                  </Text>
                  <Text
                    marginLeft="auto"
                    fontSize={9.5}
                    lineHeight="12px"
                    color={palette.faint}
                    maxWidth={140}
                    whiteSpace="nowrap"
                    overflow="hidden"
                    textOverflow="ellipsis"
                  >
                    {item.desc}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        <button
          type="button"
          className="send-message"
          title={hint}
          aria-label={`send ${label}`}
          disabled={!canSend}
          onClick={onSend}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 20 20"
            aria-hidden="true"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          >
            <path d="M10 16V4m-5 5 5-5 5 5" />
          </svg>
        </button>
      </View>
    </View>
  )
}
