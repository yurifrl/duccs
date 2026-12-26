import type { Message } from "@duck/contracts"
import type { ReactNode } from "react"
import { Input, Text, View } from "tamagui"

import { palette } from "../theme"
import { Avatar } from "./Avatar"
import { authorTitle, DeliveryNotice, type MessageAuthorView, ReviewLabel, type ReviewLocation } from "./Message"
import { pressable } from "./pressable"

export type ThreadReply = {
  author: MessageAuthorView
  text: string
  deliveries?: Message["deliveries"]
  when: string
}

export type ThreadPanelProps = {
  parent: { author: MessageAuthorView; when: string; excerpt: string } | undefined
  roomName: string
  /** How far the panel sits below the window's top edge, for a page that has a strip there (§6). */
  topInset?: number
  replies: ThreadReply[]
  review?: ReviewLocation & { onResolve?: () => void; onReopen?: () => void; onReattach?: () => void }
  value: string
  onChange: (text: string) => void
  onReply: () => void
  onClose: () => void
}

/** The thread's column at the right of the channel: one message, its replies, and a reply box. */
export function ThreadPanel({
  parent,
  roomName,
  topInset,
  replies,
  review,
  value,
  onChange,
  onReply,
  onClose,
}: ThreadPanelProps) {
  if (!parent) return null

  const send = () => {
    if (value.trim()) onReply()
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
            value={value}
            onChangeText={onChange}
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

        {review && (
          <View gap={8}>
            <ReviewLabel {...review} />
            <View flexDirection="row" gap={12} flexWrap="wrap">
              {[
                review.state.resolved ? ["Reopen review", review.onReopen] as const : ["Resolve review", review.onResolve] as const,
                ["Reattach to selection", review.onReattach] as const,
              ].map(([label, action]) => action && (
                <View key={label} {...pressable(action, label)} paddingVertical={4}>
                  <Text fontSize={12} color={palette.accentDark}>{label}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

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
                <DeliveryNotice deliveries={reply.deliveries} />
              </View>
            </View>
          ))
        )}
      </View>
    </Panel>
  )
}

/** The width the thread takes from the stage while it is open (§6). */
export const THREAD_PANEL_WIDTH = 392

type PanelProps = {
  /** The one word over the panel's title, painted upper case. */
  kicker: string
  /** The line under the kicker, naming what the panel is showing. */
  title: ReactNode
  /**
   * How far the panel's own top edge sits below the window's (§6): a page with a strip along its
   * top keeps the strip's height clear, so the header is not the row the strip paints over.
   */
  topInset?: number
  /** What the close button says, so a screen reader names the panel it shuts. */
  closeLabel: string
  onClose: () => void
  /** The scrolling part between the header and the footer. */
  children: ReactNode
  /** The row held under the body: the reply box. */
  footer?: ReactNode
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

/**
 * The column at the right of the channel (§6): a kicker, a title, one close button, a scrolling
 * body and a footer held under it.
 */
function Panel({
  kicker,
  title,
  topInset = 0,
  closeLabel,
  onClose,
  children,
  footer,
}: PanelProps) {
  return (
    // Narrow, there is no column to give it, so it lies over the page at its own width; on a phone
    // that is the whole screen, measured without the browser's own bars so the footer shows.
    <View
      role="region"
      aria-label={`${typeof title === "string" ? title : kicker} panel`}
      height={{ default: "100%", narrow: "100dvh" }}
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
      paddingTop={topInset}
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
          <Text {...KICKER}>{kicker}</Text>
          <Text marginTop={5} fontSize={11.5} lineHeight="16.675px" color={palette.faint}>
            {title}
          </Text>
        </View>

        <View
          {...pressable(onClose, closeLabel)}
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
        {children}
      </View>

      {footer === undefined ? null : (
        <View
          paddingTop={11}
          paddingHorizontal={14}
          paddingBottom={14}
          borderTopWidth={1}
          borderTopColor={palette.line}
          backgroundColor={palette.paper}
        >
          {footer}
        </View>
      )}
    </View>
  )
}
