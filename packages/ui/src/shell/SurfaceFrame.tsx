import { useMemo, useState, type ReactNode } from "react"
import { Text, View } from "tamagui"

import { SURFACE_FRAME_SANDBOX, type Surface } from "@duck/contracts"

import { palette } from "../theme"
import { Avatar } from "./Avatar"
import { pressable } from "./pressable"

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

export type SurfaceFrameProps = {
  surface: Surface
  /** Every version of this surface, for the frame's picker. */
  versions: readonly Surface[]
  onPickVersion: (version: number) => void
  children?: ReactNode
}

/**
 * The chrome around one surface (§6): what it is, whose it is, which version is
 * on screen, whether a turn is still writing it, and the picker that moves
 * between versions.
 *
 * The body is the surface itself: a frame when the surface points at a site,
 * the caller's own renderer when it passes `children`, and an honest empty card
 * otherwise. Nothing here reaches a socket, and no page posts into it: a page's
 * actions and comments belong to the renderer that draws it and knows the
 * elements it marks, which is the view the tab mounts, not this chrome.
 */
export function SurfaceFrame({ surface, versions, onPickVersion, children }: SurfaceFrameProps) {
  const [picking, setPicking] = useState(false)

  const choices = useMemo(() => newestFirst(versions), [versions])
  const name = surface.ownerDuckId.replace(/[-_]+/g, " ")
  return (
    <View width="100%" maxWidth={940} alignSelf="center">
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
          fontFamily="sans"
          fontSize={14}
          lineHeight="18px"
          fontWeight="700"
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
              boxShadow="0 14px 30px -16px rgba(0,0,0,0.6)"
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
                title={`${surface.title} — surface ${surface.id} v${surface.version}`}
                src={surface.frame.url}
                sandbox={SURFACE_FRAME_SANDBOX}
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
      </View>
    </View>
  )
}
