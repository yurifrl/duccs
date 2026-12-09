import { useState } from "react"
import { Input, Text, View } from "tamagui"

import { palette } from "../theme"
import { Avatar, type Tint } from "./Avatar"
import { pressable } from "./pressable"

/** The width the thread takes from the stage while it is open. */
export const THREAD_PANEL_WIDTH = 392

export type ThreadReply = {
  author: { name: string; tint: Tint } | undefined
  text: string
  when: string
}

export type ThreadPanelProps = {
  open: boolean
  parent: { who: string; role?: string; when: string; excerpt: string } | undefined
  roomName: string
  replies: ThreadReply[]
  onReply: (text: string) => void
  onClose: () => void
}

const KICKER = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "12.35px",
  fontWeight: "600",
  letterSpacing: 1.33,
  textTransform: "uppercase",
  color: palette.faint,
} as const

/** The thread's column at the right of the channel: one message, its replies, and a reply box. */
export function ThreadPanel({ open, parent, roomName, replies, onReply, onClose }: ThreadPanelProps) {
  const [text, setText] = useState("")

  if (!open || !parent) return null

  const send = () => {
    const trimmed = text.trim()
    if (!trimmed) return
    onReply(trimmed)
    setText("")
  }

  return (
    // Narrow, there is no column to give it, so it lies over the page at its own width; on a phone
    // that is the whole screen, measured without the browser's own bars so the reply box shows.
    <View
      height={{ default: "100vh", narrow: "100dvh" }}
      minHeight={0}
      flexDirection="column"
      backgroundColor={palette.paper}
      borderLeftWidth={1}
      borderLeftColor={palette.line2}
      position={{ default: "static", narrow: "fixed" }}
      top={0}
      right={0}
      zIndex={{ default: "unset", narrow: 30 }}
      width={{ default: "auto", narrow: THREAD_PANEL_WIDTH, phone: "100%" }}
    >
      <View
        flexDirection="row"
        alignItems="flex-start"
        justifyContent="space-between"
        gap={12}
        paddingTop={16}
        paddingHorizontal={16}
        paddingBottom={12}
        borderBottomWidth={1}
        borderBottomColor={palette.line}
      >
        <View flex={1} minWidth={0}>
          <Text {...KICKER}>thread</Text>
          <Text marginTop={5} fontSize={11.5} lineHeight="16.675px" color={palette.faint}>
            on{" "}
            <Text fontSize={11.5} fontWeight="500" color={palette.ink}>
              {`#${roomName}`}
            </Text>
            {` · ${parent.who}${parent.role ? `, ${parent.role}` : ""}`}
          </Text>
        </View>

        <View
          {...pressable(onClose, "close thread")}
          borderWidth={1}
          borderColor={palette.line2}
          borderRadius={5}
          paddingVertical={5}
          paddingHorizontal={6}
          backgroundColor={palette.card}
        >
          <Text
            fontFamily="mono"
            fontSize={8.5}
            lineHeight="8.5px"
            fontWeight="600"
            letterSpacing={0.68}
            textTransform="uppercase"
            color={palette.faint}
          >
            ×
          </Text>
        </View>
      </View>

      <View
        flex={1}
        overflow="auto"
        flexDirection="column"
        gap={13}
        paddingTop={14}
        paddingHorizontal={16}
        paddingBottom={10}
      >
        <View
          borderWidth={1}
          borderColor={palette.line}
          borderLeftWidth={2}
          borderLeftColor={palette.accent}
          borderTopLeftRadius={0}
          borderBottomLeftRadius={0}
          borderTopRightRadius={10}
          borderBottomRightRadius={10}
          backgroundColor={palette.codeBg}
          paddingVertical={10}
          paddingHorizontal={12}
        >
          <Text
            marginBottom={5}
            fontFamily="mono"
            fontSize={8.5}
            lineHeight="8.5px"
            fontWeight="600"
            letterSpacing={0.595}
            textTransform="uppercase"
            color={palette.faint}
          >
            {`${parent.who} · ${parent.when}`}
          </Text>
          <Text
            fontSize={12}
            lineHeight="18.6px"
            color={palette.muted}
            style={{
              WebkitLineClamp: 4,
              WebkitBoxOrient: "vertical",
              display: "-webkit-box",
              overflow: "hidden",
            }}
          >
            {parent.excerpt}
          </Text>
        </View>

        {replies.length === 0 ? (
          <View
            alignSelf="center"
            borderRadius={20}
            paddingVertical={4}
            paddingHorizontal={10}
            backgroundColor={palette.card}
          >
            <Text
              fontFamily="mono"
              fontSize={9}
              lineHeight="12.6px"
              fontWeight="500"
              letterSpacing={0.45}
              color={palette.faint}
            >
              no replies yet — this thread starts with you
            </Text>
          </View>
        ) : (
          replies.map((reply, index) => (
            <View
              key={`${reply.when}-${reply.author?.name ?? "you"}-${index}`}
              flexDirection="row"
              gap={9}
            >
              <Avatar
                size="sm"
                name={reply.author?.name ?? "you"}
                tint={reply.author?.tint ?? "you"}
              />
              <View flex={1} minWidth={0}>
                <View flexDirection="row" alignItems="baseline" gap={7}>
                  <Text fontSize={11} lineHeight="13.2px" fontWeight="600" color={palette.ink}>
                    {reply.author?.name ?? "you"}
                  </Text>
                  <Text
                    fontFamily="mono"
                    fontSize={8}
                    lineHeight="8px"
                    fontWeight="500"
                    letterSpacing={0.32}
                    color={palette.faint}
                  >
                    {reply.when}
                  </Text>
                </View>
                <Text marginTop={3} fontSize={12} lineHeight="18.6px" color={palette.slate}>
                  {reply.text}
                </Text>
              </View>
            </View>
          ))
        )}
      </View>

      <View
        flexDirection="row"
        alignItems="stretch"
        gap={8}
        paddingTop={11}
        paddingHorizontal={14}
        paddingBottom={14}
        borderTopWidth={1}
        borderTopColor={palette.line}
        backgroundColor={palette.paper}
      >
        <Input
          flex={1}
          minWidth={0}
          aria-label="thread reply"
          value={text}
          onChangeText={setText}
          placeholder="reply in thread"
          backgroundColor={palette.card}
          borderWidth={1}
          borderColor={palette.line2}
          borderRadius={9}
          paddingVertical={9}
          paddingHorizontal={11}
          fontSize={12}
          lineHeight="16.8px"
          color={palette.ink}
          onKeyDown={(event: { key: string; preventDefault: () => void }) => {
            if (event.key !== "Enter") return
            event.preventDefault()
            send()
          }}
        />

        <View
          {...pressable(send, "send reply")}
          alignItems="center"
          justifyContent="center"
          borderRadius={8}
          paddingHorizontal={12}
          backgroundColor={palette.accent}
        >
          <Text
            fontFamily="mono"
            fontSize={9}
            lineHeight="9px"
            fontWeight="600"
            letterSpacing={0.72}
            textTransform="uppercase"
            color={palette.sendOn}
          >
            send
          </Text>
        </View>
      </View>
    </View>
  )
}
