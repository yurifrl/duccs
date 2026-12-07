import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Text, TextArea, View } from "tamagui"

import type { Surface, SurfaceComment } from "@duck/contracts"

import { palette } from "../theme"
import { Avatar } from "./Avatar"
import { pressable } from "./pressable"

/**
 * What a framed page may do (§6): run its own code, keep its own storage and
 * submit its own forms, in an opaque origin of its own. `frame.allow` is the
 * origin the client's policy must let the page reach.
 */
const FRAME_SANDBOX = "allow-scripts allow-same-origin allow-forms"

/** The bridge a page posts on: the core's channel, name for name (§6). */
const BRIDGE_CHANNEL = "duck-surface"

/** What the draft chip explains when hovered (§6): a draft is not a version yet. */
const DRAFT_NOTE =
  "draft: written by this turn's progress commits, and promoted to the next version when the turn lands"

/** The kicker of every chrome label: mono, small, spaced out (mock `.kicker`). */
const KICKER = {
  fontFamily: "mono",
  fontSize: 8.5,
  lineHeight: "8.5px",
  fontWeight: "600",
  letterSpacing: 1.19,
  textTransform: "uppercase",
} as const

/** A chip in the meta bar: mono, quiet, one hairline. */
const CHIP = {
  fontFamily: "mono",
  fontSize: 9,
  lineHeight: "9px",
  fontWeight: "600",
  color: palette.muted,
} as const

const newestFirst = (versions: readonly Surface[]): number[] =>
  versions.map((version) => version.version).sort((left, right) => right - left)

/** A key event as the primitives type it; Tamagui renders a plain element. */
type KeyEvent = { key: string; shiftKey?: boolean; preventDefault: () => void }

type BridgePayload = {
  elementId?: unknown
  name?: unknown
  params?: unknown
  text?: unknown
}

export type SurfaceFrameProps = {
  surface: Surface
  elementIds: readonly string[]
  versions: readonly Surface[]
  comments: readonly SurfaceComment[]
  onPickVersion: (version: number) => void
  onComment: (comment: { elementId: string; text: string }) => void
  onAction?: (action: { elementId: string; name: string; params: Record<string, unknown> }) => void
  children?: ReactNode
}

/**
 * The chrome around one surface (§6): what it is, whose it is, which version is
 * on screen, whether a turn is still writing it, and the two controls that make
 * it a working document — a version picker and comment mode.
 *
 * The body is the surface itself: a frame when the surface points at a site,
 * the caller's own renderer when it passes `children`, and an honest empty card
 * otherwise. Picking a version, picking an element and writing a note are the
 * only local state; nothing here reaches a socket.
 */
export function SurfaceFrame({
  surface,
  elementIds,
  versions,
  comments,
  onPickVersion,
  onComment,
  onAction,
  children,
}: SurfaceFrameProps) {
  const [picking, setPicking] = useState(false)
  const [commenting, setCommenting] = useState(false)
  const [target, setTarget] = useState<string | undefined>(undefined)
  const [draft, setDraft] = useState("")
  const frameRef = useRef<HTMLIFrameElement | null>(null)

  const choices = useMemo(() => newestFirst(versions), [versions])

  /** The notes written on the version on screen, and on no other (§6). */
  const pins = useMemo(
    () =>
      comments.filter(
        (comment) => comment.surfaceId === surface.id && comment.version === surface.version,
      ),
    [comments, surface.id, surface.version],
  )

  /** What each element already carries, in the order the room wrote it. */
  const notes = useMemo(() => {
    const out: Record<string, string[]> = {}
    for (const pin of pins) {
      const written = out[pin.elementId]
      if (written === undefined) out[pin.elementId] = [pin.text]
      else written.push(pin.text)
    }
    return out
  }, [pins])

  const framed = surface.frame !== undefined
  /** The element a note is being written on: the pin picked, or else the first. */
  const element = target ?? elementIds[0]
  const selected = element === undefined ? undefined : notes[element]
  const canPost = element !== undefined && draft.trim() !== ""

  /**
   * A page's own clicks arrive here (§6). An origin is not evidence — a site
   * decides its own — so the window the message came from is the whole test,
   * and only a payload naming one of this version's elements can act.
   */
  useEffect(() => {
    if (!framed) return
    const onMessage = (event: MessageEvent) => {
      const frameWindow = frameRef.current?.contentWindow ?? null
      if (frameWindow === null || event.source !== frameWindow) return
      const data: unknown = event.data
      if (typeof data !== "object" || data === null) return
      const message = data as { channel?: unknown; kind?: unknown; payload?: unknown }
      if (message.channel !== BRIDGE_CHANNEL) return
      const payload: unknown = message.payload
      if (typeof payload !== "object" || payload === null) return
      const bridge = payload as BridgePayload
      if (typeof bridge.elementId !== "string" || bridge.elementId === "") return
      if (!elementIds.includes(bridge.elementId)) return

      if (message.kind === "comment") {
        if (typeof bridge.text !== "string" || bridge.text.trim() === "") return
        onComment({ elementId: bridge.elementId, text: bridge.text })
        return
      }
      if (message.kind !== "action" || onAction === undefined) return
      if (typeof bridge.name !== "string" || bridge.name === "") return
      onAction({
        elementId: bridge.elementId,
        name: bridge.name,
        params:
          typeof bridge.params === "object" && bridge.params !== null
            ? (bridge.params as Record<string, unknown>)
            : {},
      })
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [framed, elementIds, onComment, onAction])

  const send = () => {
    const text = draft.trim()
    if (element === undefined || text === "") return
    onComment({ elementId: element, text })
    setDraft("")
    setTarget(undefined)
  }

  /** Escape closes the composer first, and comment mode only after it. */
  const onKeyDown = (event: KeyEvent) => {
    if (event.key !== "Escape") return
    if (target !== undefined || draft !== "") {
      event.preventDefault()
      setDraft("")
      setTarget(undefined)
      return
    }
    if (commenting) {
      event.preventDefault()
      setCommenting(false)
    }
  }

  const name = surface.ownerDuckId.replace(/[-_]+/g, " ")

  return (
    <View width="100%" maxWidth={940} alignSelf="center" onKeyDown={onKeyDown}>
      <View
        role="toolbar"
        aria-label={`surface ${surface.id}`}
        flexDirection="row"
        alignItems="center"
        flexWrap="wrap"
        gap={10}
        minHeight={40}
        paddingVertical={6}
        borderBottomWidth={1}
        borderColor={palette.line}
      >
        <Text
          flexShrink={1}
          numberOfLines={1}
          fontFamily="serif"
          fontSize={14}
          lineHeight="18px"
          fontWeight="500"
          color={palette.ink}
        >
          {surface.title}
        </Text>
        <Text
          {...CHIP}
          color={palette.can}
          backgroundColor={palette.canSoft}
          borderRadius={4}
          paddingVertical={3}
          paddingHorizontal={5}
        >
          {surface.renderer}
        </Text>
        <View flexDirection="row" alignItems="center" gap={5}>
          <Avatar name={name} tint="can" size="bub" />
          <Text {...CHIP} color={palette.slate}>
            {name}
          </Text>
        </View>
        {surface.draft === undefined ? null : (
          <Text
            {...CHIP}
            {...{ title: DRAFT_NOTE }}
            aria-label={DRAFT_NOTE}
            color={palette.accentDark}
            backgroundColor={palette.accentSoft}
            borderRadius={4}
            paddingVertical={3}
            paddingHorizontal={5}
            letterSpacing={0.72}
            textTransform="uppercase"
          >
            draft
          </Text>
        )}

        <View
          position="relative"
          onKeyDown={(event: KeyEvent) => {
            if (event.key !== "Escape") return
            event.preventDefault()
            setPicking(false)
          }}
        >
          <View
            {...pressable(
              () => setPicking((open) => !open),
              `version ${surface.version}, choose a version`,
              picking,
            )}
            flexDirection="row"
            alignItems="center"
            gap={4}
            paddingVertical={3}
            paddingHorizontal={6}
            backgroundColor={picking ? palette.canSoft : palette.paper2}
            borderRadius={5}
          >
            <Text {...CHIP} color={picking ? palette.can : palette.slate}>
              v{surface.version}
            </Text>
            <Text {...CHIP} fontSize={7.5} color={palette.faint}>
              {picking ? "▲" : "▼"}
            </Text>
          </View>
          {picking ? (
            <View
              position="absolute"
              top={26}
              right={0}
              zIndex={20}
              minWidth={84}
              padding={4}
              backgroundColor={palette.card}
              borderWidth={1}
              borderColor={palette.line}
              borderRadius={8}
              boxShadow="0 14px 30px -16px rgba(20,18,14,0.6)"
            >
              {choices.length === 0 ? (
                <Text {...CHIP} color={palette.faint} paddingVertical={4} paddingHorizontal={7}>
                  only v{surface.version}
                </Text>
              ) : (
                choices.map((version) => (
                  <View
                    key={version}
                    {...pressable(
                      () => {
                        onPickVersion(version)
                        setPicking(false)
                      },
                      `show version ${version}`,
                      version === surface.version,
                    )}
                    flexDirection="row"
                    alignItems="center"
                    justifyContent="space-between"
                    gap={8}
                    paddingVertical={4}
                    paddingHorizontal={7}
                    backgroundColor={version === surface.version ? palette.canSoft : undefined}
                    borderRadius={5}
                  >
                    <Text {...CHIP} color={version === surface.version ? palette.can : palette.slate}>
                      v{version}
                    </Text>
                    {version === surface.version ? (
                      <Text {...CHIP} fontSize={7.5} color={palette.can}>
                        on screen
                      </Text>
                    ) : null}
                  </View>
                ))
              )}
            </View>
          ) : null}
        </View>

        <View
          {...pressable(
            () => {
              setCommenting((on) => !on)
              setTarget(undefined)
              setDraft("")
            },
            commenting ? "leave comment mode" : "comment on an element",
            commenting,
          )}
          paddingVertical={3}
          paddingHorizontal={6}
          backgroundColor={commenting ? palette.accentSoft : "transparent"}
          borderWidth={1}
          borderColor={commenting ? palette.accentLine : palette.line}
          borderRadius={5}
        >
          <Text {...CHIP} color={commenting ? palette.accentDark : palette.slate}>
            comment
          </Text>
        </View>
      </View>

      <View position="relative" marginTop={10}>
        <View
          backgroundColor={palette.card}
          borderWidth={1}
          borderColor={palette.line}
          borderRadius={9}
          overflow="hidden"
        >
          {surface.frame === undefined ? (
            <View padding={12} minHeight={120}>
              {children ?? (
                <View
                  borderWidth={1}
                  borderStyle="dashed"
                  borderColor={palette.line2}
                  borderRadius={8}
                  padding={12}
                  gap={5}
                  backgroundColor={palette.card}
                >
                  <Text {...KICKER} color={palette.faint}>
                    nothing to draw
                  </Text>
                  <Text fontFamily="mono" fontSize={11} lineHeight="16px" color={palette.muted}>
                    this surface is drawn by its plugin renderer
                  </Text>
                  <Text fontFamily="mono" fontSize={9} lineHeight="13px" color={palette.faint}>
                    {`v${surface.version} · ${surface.renderer}`}
                  </Text>
                </View>
              )}
            </View>
          ) : (
            <View>
              <View
                paddingVertical={5}
                paddingHorizontal={12}
                borderBottomWidth={1}
                borderColor={palette.line}
                backgroundColor={palette.paper2}
              >
                <Text
                  fontFamily="mono"
                  fontSize={8.5}
                  lineHeight="12px"
                  letterSpacing={0.68}
                  textTransform="uppercase"
                  color={palette.faint}
                >
                  {`allow ${surface.frame.allow} · the client's own policy must allow it`}
                </Text>
              </View>
              <iframe
                ref={frameRef}
                title={`${surface.title} — surface ${surface.id} v${surface.version}`}
                src={surface.frame.url}
                sandbox={FRAME_SANDBOX}
                referrerPolicy="no-referrer"
                style={{
                  width: "100%",
                  height: "clamp(320px, 62vh, 760px)",
                  border: 0,
                  display: "block",
                  backgroundColor: palette.card,
                }}
              />
            </View>
          )}
        </View>

        {commenting ? (
          <View
            position="absolute"
            top={8}
            left={-13}
            zIndex={20}
            gap={6}
            flexDirection="column"
            alignItems="flex-start"
          >
            {elementIds.length === 0 ? null : (
              elementIds.map((id, at) => {
                const on = id === element
                return (
                  <View
                    key={id}
                    {...pressable(() => setTarget(id), `comment on ${id}`, on)}
                    alignItems="center"
                    justifyContent="center"
                    minWidth={20}
                    height={20}
                    paddingHorizontal={5}
                    backgroundColor={on ? palette.can : palette.canSoft}
                    borderWidth={1}
                    borderColor={palette.can}
                    borderRadius={10}
                    boxShadow={`0 0 0 2px ${palette.card}`}
                  >
                    <Text
                      fontFamily="mono"
                      fontSize={8.5}
                      lineHeight="8.5px"
                      fontWeight="600"
                      letterSpacing={0.2}
                      color={on ? palette.sendOn : palette.can}
                    >
                      {at + 1}
                    </Text>
                  </View>
                )
              })
            )}
          </View>
        ) : null}
      </View>

      {commenting ? (
        <View marginTop={16} gap={8}>
          <Text {...KICKER} color={palette.faint}>
            {elementIds.length === 0 ? "no elements to comment on" : "pick an element"}
          </Text>

          {selected === undefined ? null : (
            <View
              gap={5}
              padding={8}
              backgroundColor={palette.canSoft}
              borderWidth={1}
              borderColor={palette.line}
              borderRadius={7}
            >
              <Text {...KICKER} color={palette.can}>
                {`${selected.length} ${selected.length === 1 ? "note" : "notes"} on ${element ?? ""}`}
              </Text>
              {selected.map((text, at) => (
                <Text
                  key={`${element}-${at}`}
                  fontFamily="serif"
                  fontSize={11.5}
                  lineHeight="16px"
                  color={palette.slate}
                >
                  {text}
                </Text>
              ))}
            </View>
          )}

          <View
            onKeyDown={(event: KeyEvent) => {
              if (event.key !== "Enter" || event.shiftKey === true) return
              event.preventDefault()
              send()
            }}
            gap={6}
          >
            <Text {...KICKER} color={palette.faint}>
              {element === undefined ? "comment" : `comment on ${element}`}
            </Text>
            <TextArea
              aria-label={element === undefined ? "comment" : `comment on ${element}`}
              value={draft}
              onChangeText={setDraft}
              rows={2}
              minHeight={46}
              padding={8}
              fontFamily="sans"
              fontSize={12}
              lineHeight="17px"
              color={palette.ink}
              backgroundColor={palette.card}
              borderWidth={1}
              borderColor={palette.line}
              borderRadius={7}
              placeholder="what should change here? it lands in the chat, pointing at this element."
              placeholderTextColor={palette.placeholder}
            />
            <View flexDirection="row" alignItems="center" gap={8}>
              <View
                {...pressable(send, "post comment")}
                paddingVertical={4}
                paddingHorizontal={9}
                backgroundColor={canPost ? palette.accent : palette.sendOff}
                borderRadius={5}
              >
                <Text
                  {...CHIP}
                  color={canPost ? palette.sendOn : palette.sendOffFg}
                  textTransform="uppercase"
                  letterSpacing={0.72}
                >
                  post to chat
                </Text>
              </View>
              <Text {...CHIP} color={palette.faint} fontWeight="400">
                ⏎ posts · shift+⏎ new line
              </Text>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  )
}
