import { useState } from "react"
import { Input, Text, View } from "tamagui"

import { palette } from "../theme"
import { Avatar } from "./Avatar"
import { authorTitle, type MessageAuthorView } from "./Message"
import { Panel } from "./Panel"
import { pressable } from "./pressable"

export type ThreadReply = {
  author: MessageAuthorView
  text: string
  when: string
}

export type ThreadPanelProps = {
  parent: { author: MessageAuthorView; when: string; excerpt: string } | undefined
  roomName: string
  /** How far the panel sits below the window's top edge, for a page that has a strip there (§6). */
  topInset?: number
  replies: ThreadReply[]
  onReply: (text: string) => void
  onClose: () => void
}

/** The thread's column at the right of the channel: one message, its replies, and a reply box. */
export function ThreadPanel({
  parent,
  roomName,
  topInset,
  replies,
  onReply,
  onClose,
}: ThreadPanelProps) {
  const [text, setText] = useState("")

  if (!parent) return null

  const send = () => {
    const trimmed = text.trim()
    if (!trimmed) return
    onReply(trimmed)
    setText("")
  }

  return (
    <Panel
      kicker="thread"
      title={
        <>
          on{" "}
          <Text fontSize={11.5} fontWeight="500" color={palette.ink}>
            {`#${roomName}`}
          </Text>
          {` · ${authorTitle(parent.author)} · ${parent.when}`}
        </>
      }
      closeLabel="close the thread"
      topInset={topInset}
      onClose={onClose}
      footer={
        <View flexDirection="row" alignItems="stretch" gap={8}>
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
      }
    >
      <View flexDirection="column" gap={13}>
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
            {`${authorTitle(parent.author)} · ${parent.when}`}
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
            <View key={`${reply.when}-${reply.author.name}-${index}`} flexDirection="row" gap={9}>
              {reply.author.kind === "system" ? (
                <View width={24} />
              ) : (
                <Avatar size="sm" name={reply.author.name} tint={reply.author.tint} />
              )}
              <View flex={1} minWidth={0}>
                <View flexDirection="row" alignItems="baseline" gap={7}>
                  <Text fontSize={11} lineHeight="13.2px" fontWeight="600" color={palette.ink}>
                    {reply.author.name}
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
    </Panel>
  )
}
