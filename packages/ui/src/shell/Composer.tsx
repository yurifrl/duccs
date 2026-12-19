import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Text, TextArea, View, type TamaguiElement } from "tamagui"

import { palette } from "../theme"
import { Avatar } from "./Avatar"
import { pressable } from "./pressable"
import { shortPath } from "./short-path"

/** A duck the composer may mention (§6). */
export type MentionDuck = { id: string; name: string; role: string }

/** What a message carries besides its text: a file it points at, or a duck (§6). */
export type ComposerRef = { kind: "file" | "duck"; id: string }

type MenuItem = {
  kind: "duck" | "file" | "cmd"
  id: string
  label: string
  desc: string
}

type Menu = {
  mode: "mention" | "cmd"
  title: string
  /** How many characters before the caret the menu replaces. */
  tokenLength: number
  items: MenuItem[]
}

const FILES_COMMANDS: MenuItem[] = [
  { kind: "cmd", id: "files", label: "/files", desc: "open the files tab — add, remove" },
]

/** How tall the field grows with its text before the rest scrolls inside it. */
const MAX_FIELD_HEIGHT = 150

/**
 * The input bar (§6). The text and the refs are the caller's; sending is the
 * caller's command. Typing `@` offers the room's ducks, `/files` offers the
 * room's files, and either pick becomes a ref on the posted message.
 */
export function Composer({
  value,
  onChange,
  onSend,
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
  placeholder: string
  hint: string
  disabled?: boolean
  ducks?: readonly MentionDuck[]
  files?: readonly string[]
  refs?: readonly ComposerRef[]
  onRefsChange?: (next: ComposerRef[]) => void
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
  const canSend = !disabled && (value.trim().length > 0 || refs.length > 0)

  // The field grows with the draft up to the limit and scrolls inside it after that. Measure with
  // the height cleared, then put back the scroll position: typing past the limit must not jump.
  useLayoutEffect(() => {
    const node = box()
    if (node === null) return
    if (value === "") {
      node.style.height = ""
      node.scrollTop = 0
      return
    }
    const scrolled = node.scrollTop
    node.style.height = "auto"
    node.style.height = `${Math.min(node.scrollHeight, MAX_FIELD_HEIGHT)}px`
    node.scrollTop = scrolled
  }, [value])

  const menu = useMemo<Menu | undefined>(() => {
    if (disabled || dismissed) return undefined
    const before = value.slice(0, caret)
    const mention = /(?:^|\s)@([\w-]*)$/.exec(before)
    if (mention) {
      const query = mention[1].toLowerCase()
      const items: MenuItem[] = ducks
        .filter((duck) => !query || `${duck.name} ${duck.role}`.toLowerCase().includes(query))
        .slice(0, 7)
        .map((duck) => ({
          kind: "duck",
          id: duck.id,
          label: duck.name,
          desc: duck.role,
        }))
      return {
        mode: "mention",
        title: query ? "ducks matching" : "mention a duck",
        tokenLength: mention[0].length,
        items,
      }
    }

    const command = /^\/(\w*)\s*(.*)$/.exec(before.split("\n")[0])
    if (!command) return undefined
    const name = command[1].toLowerCase()
    const argument = command[2].toLowerCase()
    if (!"files".startsWith(name)) return undefined
    const items: MenuItem[] = argument ? [] : [...FILES_COMMANDS]
    files
      .filter((file) => file.toLowerCase().includes(argument))
      .slice(0, 7)
      .forEach((file) => {
        items.push({
          kind: "file",
          id: file,
          label: shortPath(file, home),
          desc: "attach to this message",
        })
      })
    return {
      mode: "cmd",
      title: argument ? "files matching" : "pick a file",
      tokenLength: command[0].length,
      items,
    }
  }, [value, caret, ducks, files, disabled, dismissed, home])

  const shown = menu && menu.items.length > 0 ? menu : undefined
  const at = shown ? Math.min(active, shown.items.length - 1) : 0

  function change(text: string) {
    onChange(text)
    setCaret(box()?.selectionStart ?? text.length)
    setActive(0)
    setDismissed(false)
  }

  function addRef(next: ComposerRef) {
    if (!onRefsChange) return
    if (refs.some((ref) => ref.kind === next.kind && ref.id === next.id)) return
    onRefsChange([...refs, next])
  }

  function pick(item: MenuItem) {
    const element = box()
    setDismissed(true)
    if (item.kind === "duck") {
      const before = value.slice(0, caret).replace(/@[\w-]*$/, "")
      const after = value.slice(caret)
      const inserted = `@${item.label} `
      onChange(before + inserted + after)
      const next = before.length + inserted.length
      requestAnimationFrame(() => {
        element?.focus()
        element?.setSelectionRange(next, next)
        setCaret(next)
      })
      addRef({ kind: "duck", id: item.id })
      return
    }
    if (item.kind === "file") {
      onChange("")
      setCaret(0)
      addRef({ kind: "file", id: item.id })
      element?.focus()
      return
    }
    onChange("")
    setCaret(0)
    onOpenFiles?.()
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
      paddingBottom={18}
      style={{
        background: palette.paper,
      }}
    >
      {status ?? null}

      <View
        display="grid"
        gridTemplateColumns="25px minmax(0,1fr) auto"
        gap={12}
        alignItems="start"
        backgroundColor={palette.card}
        borderRadius={8}
        paddingTop={12}
        paddingBottom={12}
        paddingLeft={12}
        paddingRight={12}
      >
        <View marginTop={2}>
          <Avatar tint="you" name="you" />
        </View>

        <View minWidth={0} position="relative">
          {refs.length === 0 ? null : (
            <View flexDirection="row" flexWrap="wrap" gap={6} paddingTop={2} paddingBottom={6}>
              {refs.map((ref, index) => (
                <View
                  key={`${ref.kind}:${ref.id}`}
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
                    fontFamily="mono"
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
                    fontFamily="mono"
                    fontSize={10}
                    lineHeight="10px"
                    fontWeight="500"
                    color={ref.kind === "duck" ? palette.syn : palette.slate}
                  >
                    {ref.kind === "duck" ? ref.id : shortPath(ref.id, home)}
                  </Text>
                  <View
                    {...pressable(() => dropRef(index), `remove ${ref.id}`)}
                    width={13}
                    height={13}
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
            aria-label="message"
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
            onKeyDown={(event: {
              key: string
              shiftKey: boolean
              preventDefault: () => void
            }) => {
              if (shown) {
                if (event.key === "ArrowDown") {
                  event.preventDefault()
                  setActive((at + 1) % shown.items.length)
                  return
                }
                if (event.key === "ArrowUp") {
                  event.preventDefault()
                  setActive((at - 1 + shown.items.length) % shown.items.length)
                  return
                }
                if (event.key === "Escape") {
                  event.preventDefault()
                  setDismissed(true)
                  return
                }
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault()
                  pick(shown.items[at])
                  return
                }
              }
              if (event.key !== "Enter" || event.shiftKey) return
              event.preventDefault()
              if (canSend) onSend()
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
                fontFamily="mono"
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
                      fontFamily="mono"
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
                    fontFamily="mono"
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

        <View
          {...(canSend ? pressable(onSend, "send message") : {})}
          alignSelf="end"
          alignItems="center"
          justifyContent="center"
          flexDirection="row"
          gap={6}
          height={28}
          paddingHorizontal={9}
          borderRadius={7}
          backgroundColor={{
            default: canSend ? palette.accent : palette.sendOff,
            hover: canSend ? palette.accentDark : palette.sendOff,
          }}
          cursor={canSend ? "pointer" : "default"}
        >
          <Text
            fontFamily="mono"
            fontSize={9.5}
            lineHeight="9.5px"
            fontWeight="600"
            letterSpacing={0.76}
            textTransform="uppercase"
            color={canSend ? palette.sendOn : palette.sendOffFg}
          >
            send
          </Text>
          <Text
            fontFamily="mono"
            fontSize={11}
            lineHeight="11px"
            color={canSend ? palette.sendOn : palette.sendOffFg}
            opacity={0.8}
          >
            ↵
          </Text>
        </View>
      </View>

      <Text
        marginTop={7}
        marginHorizontal={2}
        fontFamily="mono"
        fontSize={9.5}
        lineHeight="13.3px"
        fontWeight="500"
        letterSpacing={0.29}
        color={palette.faint}
      >
        {hint}
      </Text>
    </View>
  )
}
