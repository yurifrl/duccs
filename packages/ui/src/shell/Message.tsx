import type { ReactNode } from "react"
import type { DuckSpec, Message, MessagePart, MessageRef, ReviewState, SaveTargetInfo, TurnStep } from "@duck/contracts"
import { SYSTEM_AUTHOR, YOU_AUTHOR } from "@duck/contracts"
import { Text, View } from "tamagui"

import { DiffBlock } from "../blocks/Diff"
import { PartView } from "../catalog"
import { palette } from "../theme"
import { Markdown } from "../marks"
import { Avatar, TINT_COLORS, type Tint, tintOf } from "./Avatar"
import { SaveMenu } from "./SaveMenu"
import { StepsMenu } from "./StepsMenu"
import { shortPath, tailOfPath } from "./short-path"
import { clock } from "./clock"
import { pressable } from "./pressable"

/** Only public delivery outcomes and action names belong next to a message. */
export function DeliveryNotice({ deliveries }: Pick<Message, "deliveries">) {
  const notices = deliveries?.flatMap(({ duckId, status, actions }) => {
    const summary = actions?.map(({ name, outcome }) => `${name} (${outcome})`).join(", ")
    if (status === "replied" && !summary) return []
    return [`${duckId} · ${status}${summary ? " · " + summary : ""}`]
  })
  if (!notices?.length) return null
  return (
    <Text role="status" marginTop={4} fontSize={11} lineHeight="16px" color={palette.muted}>
      {notices.join("  ·  ")}
    </Text>
  )
}

/**
 * Who wrote a message, as the room names and titles it (§3, §6): you, the system's own line, or a
 * duck of the roster. An author id becomes one of these through `authorOf` and nowhere else, so a
 * name, a tint, a title and the blind badge are read the same by every surface that prints an
 * author.
 */
export type MessageAuthorView = {
  kind: "you" | "system" | "duck"
  name: string
  tint: Tint
  /** The duck's role or title; the head prints it beside the name. */
  role?: string
  /** A blind duck never reads the code or the thread (§3). */
  blind?: boolean
}

/**
 * Who an author id names, as the room shows it (§3, §6). A duck the roster no longer holds is named
 * by its id: its messages remain, and the room still shows who wrote them.
 */
export function authorOf(author: string, duck: DuckSpec | undefined): MessageAuthorView {
  if (author === YOU_AUTHOR) return { kind: "you", name: "you", tint: "you" }
  if (author === SYSTEM_AUTHOR) return { kind: "system", name: "system", tint: "you" }
  if (duck === undefined) return { kind: "duck", name: author, tint: "duck" }
  return {
    kind: "duck",
    name: duck.name,
    tint: tintOf(duck.color),
    ...(duck.title ? { role: duck.title } : {}),
    blind: duck.blind,
  }
}

export interface ReviewLocation {
  state: ReviewState
  outdated?: boolean
}

export function ReviewLabel({ state, outdated }: ReviewLocation) {
  const { anchor, resolved } = state
  return (
    <Text fontFamily="mono" fontSize={11} lineHeight="16px" color={palette.accentDark}>
      {`${anchor.path} · ${anchor.from}–${anchor.to} · ${resolved ? "resolved" : "open"}${outdated ? " · outdated" : ""}`}
    </Text>
  )
}

/** A name with the title its spec gives it, as the thread prints the author of a message (§3, §6). */
export function authorTitle(author: MessageAuthorView): string {
  return author.role === undefined ? author.name : `${author.name}, ${author.role}`
}

/**
 * Text with `@duck` mentions marked the way §6 shows them. Names come from the
 * room's roster; a name that is not in it stays plain text.
 */
export function Mentions({ text, names }: { text: string; names: readonly string[] }) {
  const ordered = [...names].sort((a, b) => b.length - a.length)
  const hits: { at: number; end: number; name: string }[] = []
  for (const name of ordered) {
    const needle = `@${name}`
    let from = text.indexOf(needle)
    while (from !== -1) {
      hits.push({ at: from, end: from + needle.length, name })
      from = text.indexOf(needle, from + needle.length)
    }
  }
  hits.sort((a, b) => a.at - b.at)

  const runs: { text: string; mention: boolean }[] = []
  let cursor = 0
  for (const hit of hits) {
    if (hit.at < cursor) continue
    if (hit.at > cursor) runs.push({ text: text.slice(cursor, hit.at), mention: false })
    runs.push({ text: text.slice(hit.at, hit.end), mention: true })
    cursor = hit.end
  }
  if (cursor < text.length) runs.push({ text: text.slice(cursor), mention: false })

  return (
    <>
      {runs.map((run, index) =>
        run.mention ? (
          <Text
            key={index}
            fontFamily="mono"
            fontSize={11}
            lineHeight="19px"
            fontWeight="600"
            letterSpacing={0.11}
            color={palette.accentDark}
            backgroundColor={palette.accentSoft}
            borderWidth={1}
            borderColor={palette.accentLine}
            borderRadius={5}
            paddingHorizontal={4}
          >
            {run.text}
          </Text>
        ) : (
          <Text key={index} fontFamily="sans" fontSize={13} lineHeight="19.5px" color={palette.slate}>
            {run.text}
          </Text>
        ),
      )}
    </>
  )
}

/** The chips a message carries for what it follows (§6): a file or a duck. */
export function Refs({ refs }: { refs: readonly MessageRef[] }) {
  if (refs.length === 0) return null
  return (
    <View flexDirection="row" flexWrap="wrap" gap={6} marginTop={9}>
      {refs.map((ref) => {
        const duck = ref.kind === "duck"
        return (
          <View
            key={`${ref.kind}/${ref.id}`}
            maxWidth="100%"
            minWidth={0}
            flexDirection="row"
            alignItems="center"
            gap={5}
            paddingVertical={3}
            paddingHorizontal={7}
            borderWidth={1}
            borderColor={palette.line}
            borderRadius={6}
            backgroundColor={palette.card}
          >
            <Text
              fontFamily="sans"
              fontSize={9}
              lineHeight="7.5px"
              fontWeight="600"
              letterSpacing={0.6}
              textTransform="uppercase"
              color={duck ? palette.syn : palette.faint}
            >
              {duck ? "@" : ref.kind}
            </Text>
            <Text
              fontFamily="mono"
              fontSize={11}
              lineHeight="14px"
              flexShrink={1}
              minWidth={0}
              numberOfLines={1}
              fontWeight="500"
              color={duck ? palette.syn : palette.slate}
            >
              {ref.kind === "file" ? shortPath(ref.id, undefined) : ref.id}
            </Text>
          </View>
        )
      })}
    </View>
  )
}

const BADGE = {
  fontFamily: "sans",
  fontSize: 9,
  lineHeight: "14px",
  fontWeight: "600",
  paddingHorizontal: 4,
  borderRadius: 3,
} as const

function Head({
  author,
  when,
  editFile,
  blind,
}: {
  author: MessageAuthorView
  when: number
  editFile?: string
  blind: boolean
}) {
  const tint = author.tint
  return (
    <View flexDirection="row" flexWrap="wrap" alignItems="center" gap={6} minHeight={20} marginBottom={3}>
      {author.kind === "system" ? (
        <Text fontFamily="sans" fontSize={12} lineHeight="16px" fontWeight="600" color={palette.faint}>
          system
        </Text>
      ) : (
        <Text
          fontFamily="sans"
          fontSize={13}
          lineHeight="19.5px"
          fontWeight="700"
          letterSpacing={0}
          color={TINT_COLORS[tint].color}
        >
          {author.name}
        </Text>
      )}
      {author.kind === "duck" && (
        <Text aria-label={author.role} {...BADGE} color="#ecdcff" backgroundColor="#574279">
          DUCK
        </Text>
      )}
      {blind && (
        <Text
          {...BADGE}
          color={palette.muted}
          backgroundColor={palette.sendOff}
          aria-label="never reads the code or the thread; answers one message"
        >
          BLIND
        </Text>
      )}
      {editFile && (
        <Text
          fontFamily="sans"
          fontSize={11}
          lineHeight="16px"
          color={palette.accentDark}
          numberOfLines={1}
          flexShrink={1}
          aria-label={`file ${editFile}`}
        >
          Edited {tailOfPath(editFile)}
        </Text>
      )}
      <Text flexShrink={0} fontFamily="sans" fontSize={11} lineHeight="16px" color={palette.faint}>
        {clock(when)}
      </Text>
    </View>
  )
}

/** A text part, and only a text part: `tool-*` parts share the `type` string field. */
function isText(part: MessagePart): part is Extract<MessagePart, { type: "text" }> {
  return part.type === "text"
}

function textOf(parts: readonly MessagePart[]): string {
  return parts
    .filter(isText)
    .map((part) => part.text)
    .join("")
}

/** An edit block's part, narrowed: the card's own file chip reads its `data.file`. */
function isEdit(part: MessagePart): part is Extract<MessagePart, { type: "data-edit" }> {
  return part.type === "data-edit"
}

/**
 * One message in the room log (§6): its author, its parts and its reply line.
 * A part is drawn by `PartView`; a text part is a paragraph.
 */
export function Message({
  message,
  author,
  names,
  replies,
  review,
  onReply,
  saveTargets,
  onSave,
  renderSurface,
  loadSteps,
  live = false,
}: {
  message: Message
  author: MessageAuthorView
  names: readonly string[]
  replies: number
  review?: ReviewLocation
  onReply: () => void
  /** The registered save targets, when this message can be saved (§10). */
  saveTargets?: readonly SaveTargetInfo[]
  /** Reports the chosen target's id; the message itself writes nothing. */
  onSave?: (targetId: string) => void
  /** Draws a `data-surface` part in place; without it the part is its chip (§6). */
  renderSurface?: (surfaceId: string, version: number) => ReactNode
  /** Reads what the duck thought and called to write this message; with it the row has its "…" (§8). */
  loadSteps?: () => Promise<readonly TurnStep[]>
  live?: boolean
}) {
  const mine = author.kind === "you"
  const edit = message.parts.length === 1 ? message.parts.filter(isEdit).at(0) : undefined
  const editFile = edit?.data.file
  // A blind duck's card is the only thing it can post; the badge would repeat
  // what the card already says (§3, §6).
  const blind = author.blind === true && edit === undefined

  return (
    <View
      display="grid"
      gridTemplateColumns="var(--message-size, 33px) minmax(0,1fr)"
      style={{ gap: "var(--message-gap, 12px)" }}
      alignItems="start"
      paddingVertical={0}
      borderRadius={4}
      backgroundColor={{ default: "transparent", hover: palette.paper2 }}
    >
      {author.kind === "system" ? <View /> : <Avatar size="message" name={author.name} tint={author.tint} />}
      <View minWidth={0}>
        <Head author={author} when={message.at} editFile={editFile} blind={blind} />
        {review && (
          <View {...pressable(onReply, `Open review on ${review.state.anchor.path}`)} alignSelf="flex-start">
            <ReviewLabel {...review} />
          </View>
        )}
        {mine ? (
          <View maxWidth={560}>
            <Text fontFamily="sans" fontSize={13} lineHeight="19.5px" color={palette.slate}>
              <Mentions text={textOf(message.parts)} names={names} />
            </Text>
            <Refs refs={message.refs ?? []} />
            <DeliveryNotice deliveries={message.deliveries} />
          </View>
        ) : edit === undefined ? (
          message.parts.length === 0 ? null : (
            <>
              {message.parts.map((part, index) =>
                index === 0 && isText(part) ? (
                  <Lead key={index} text={part.text} />
                ) : (
                  <PartView key={index} part={part} renderSurface={renderSurface} />
                ),
              )}
              <Refs refs={message.refs ?? []} />
            </>
          )
        ) : (
          <DiffBlock data={edit.data} framed={false} />
        )}

        <View flexDirection="row" alignItems="center" marginTop={3} minHeight={14}>
          {live ? (
            <Text
              fontFamily="mono"
              fontSize={9}
              lineHeight="10.8px"
              fontWeight="500"
              letterSpacing={0.54}
              textTransform="uppercase"
              color={palette.faint}
            >
              writing…
            </Text>
          ) : null}
          <View
            {...pressable(onReply, "reply in thread")}
            display={live ? "none" : "flex"}
            borderWidth={1}
            borderColor={replies > 0 ? palette.accentLine : "transparent"}
            backgroundColor={replies > 0 ? palette.accentSoft : "transparent"}
            borderRadius={6}
            paddingVertical={3}
            paddingHorizontal={6}
            marginLeft={-6}
          >
            <Text fontFamily="sans" fontSize={12} lineHeight="16px" color={palette.accentDark}>
              {replies > 0 ? `${replies} ${replies === 1 ? "reply" : "replies"}` : "↳ Reply in thread"}
            </Text>
          </View>
          {live || loadSteps === undefined ? null : (
            <View marginLeft={8}>
              <StepsMenu load={loadSteps} />
            </View>
          )}
          {live || saveTargets === undefined || onSave === undefined ? null : (
            <View marginLeft={8}>
              <SaveMenu targets={saveTargets} onSave={onSave} />
            </View>
          )}
        </View>
      </View>
    </View>
  )
}

/** A duck's opening paragraph: the lead the room reads first (§6). */
function Lead({ text }: { text: string }) {
  return (
    <View maxWidth="70ch">
      <Markdown text={text} tone="lead" />
    </View>
  )
}

/** A room's system line: nothing to reply to, centred (§6). */
export function SystemLine({ text }: { text: string }) {
  return (
    <View alignSelf="center">
      <Text
        fontFamily="sans"
        fontSize={11}
        lineHeight="16px"
        fontWeight="500"
        letterSpacing={0.47}
        color={palette.faint}
        backgroundColor={palette.card}
        borderRadius={20}
        paddingVertical={4}
        paddingHorizontal={10}
      >
        {text}
      </Text>
    </View>
  )
}
