import type { DuckSpec, InstalledPlugin, InstalledSkill } from "@duck/contracts"
import { useState, type ReactNode } from "react"
import { Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import { Avatar, TINT_COLORS, type Tint } from "./Avatar"
import { pressable } from "./pressable"

export type LibraryPaneProps = {
  ducks: readonly DuckSpec[]
  roomDuckIds: readonly string[]
  skills: readonly InstalledSkill[]
  plugins: readonly InstalledPlugin[]
  busy: boolean
  onEdit: (duckId: string) => void
  onCreate: () => void
  onAddToRoom: (duckId: string) => void
  onRemoveFromRoom: (duckId: string) => void
  onExport: (duckId: string) => void
  onCreateSkill: (name: string, description: string) => void
}

const KICKER = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "12.35px",
  fontWeight: "600",
  letterSpacing: 1.4,
  textTransform: "uppercase",
  color: palette.faint,
} as const

const NOTE = {
  fontSize: 10.5,
  lineHeight: "15.2px",
  color: palette.faint,
} as const

const NAME = {
  fontSize: 11.5,
  lineHeight: "15px",
  fontWeight: "600",
  color: palette.ink,
} as const

const DIM = {
  fontSize: 10,
  lineHeight: "14px",
  color: palette.faint,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
} as const

const MONO = {
  fontFamily: "mono",
  fontSize: 11.5,
  lineHeight: "15px",
  fontWeight: "600",
  color: palette.ink,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
} as const

const META = {
  fontFamily: "mono",
  fontSize: 9,
  lineHeight: "13px",
  letterSpacing: 0.36,
  color: palette.faint,
} as const

const CHIP = {
  fontFamily: "mono",
  fontSize: 7.5,
  lineHeight: "7.5px",
  fontWeight: "600",
  letterSpacing: 0.6,
  textTransform: "uppercase",
  color: palette.faint,
} as const

const LINK = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "12px",
  fontWeight: "600",
  letterSpacing: 0.38,
  color: palette.muted,
} as const

const EMPTY = {
  paddingVertical: 12,
  paddingHorizontal: 8,
  fontSize: 11.5,
  lineHeight: "16px",
  color: palette.faint,
} as const

const FIELD = {
  minHeight: 30,
  paddingVertical: 6,
  paddingHorizontal: 9,
  backgroundColor: palette.card,
  borderWidth: 1,
  borderColor: palette.line2,
  borderRadius: 7,
  color: palette.ink,
  placeholderTextColor: palette.placeholder,
  fontFamily: "mono",
  fontSize: 11.5,
  lineHeight: "17px",
  outline: "none",
} as const

const TINTS = Object.keys(TINT_COLORS) as Tint[]

/** A dim state word: `system`, `installed`, `off`. */
function Tag({ label }: { label: string }) {
  return (
    <View
      alignSelf="flex-start"
      borderWidth={1}
      borderColor={palette.line}
      borderRadius={4}
      paddingVertical={2}
      paddingHorizontal={4}
    >
      <Text {...CHIP}>{label}</Text>
    </View>
  )
}

/** One icon-only control of a row; `active` makes it a toggle in the tree. */
function IconButton({
  glyph,
  label,
  onPress,
  disabled,
  active,
  color,
}: {
  glyph: string
  label: string
  onPress: () => void
  disabled: boolean
  active?: boolean
  color?: string
}) {
  return (
    <View
      {...pressable(() => {
        if (!disabled) onPress()
      }, label, active)}
      aria-disabled={disabled}
      width={19}
      height={19}
      alignItems="center"
      justifyContent="center"
      borderRadius={5}
      backgroundColor={{ hover: palette.line }}
    >
      <Text fontFamily="mono" fontSize={11} lineHeight="11px" fontWeight="600" color={color ?? palette.faint}>
        {glyph}
      </Text>
    </View>
  )
}

/** A section of the pane: a mono kicker with one optional action, then its rows. */
function Section({ kicker, action, children }: { kicker: string; action?: ReactNode; children: ReactNode }) {
  return (
    <View marginTop={18}>
      <View
        flexDirection="row"
        alignItems="center"
        justifyContent="space-between"
        gap={8}
        paddingHorizontal={8}
        marginBottom={8}
      >
        <Text {...KICKER}>{kicker}</Text>
        {action}
      </View>
      {children}
    </View>
  )
}

function DuckRow({
  duck,
  inRoom,
  starred,
  busy,
  onEdit,
  onAdd,
  onRemove,
  onStar,
  onExport,
}: {
  duck: DuckSpec
  inRoom: boolean
  starred: boolean
  busy: boolean
  onEdit: () => void
  onAdd: () => void
  onRemove: () => void
  onStar: () => void
  onExport: () => void
}) {
  return (
    <View role="listitem" flexDirection="row" alignItems="center" gap={2} borderRadius={8} backgroundColor={{ hover: palette.hoverRow }}>
      <View
        {...pressable(() => {
          if (!busy) onEdit()
        }, `edit ${duck.name}`)}
        aria-disabled={busy}
        flex={1}
        minWidth={0}
        flexDirection="row"
        alignItems="center"
        gap={8}
        paddingVertical={4}
        paddingHorizontal={8}
        borderRadius={8}
        backgroundColor={{ hover: palette.paper2 }}
      >
        <Avatar name={duck.name} tint={TINTS.includes(duck.color as Tint) ? (duck.color as Tint) : "duck"} size="sm" />
        <View flex={1} minWidth={0} flexDirection="column">
          <View flexDirection="row" alignItems="center" gap={5}>
            <Text {...NAME} flexShrink={1} whiteSpace="nowrap" overflow="hidden" textOverflow="ellipsis">
              {duck.name}
            </Text>
            {duck.origin === "system" ? <Tag label="system" /> : null}
            {duck.origin === "installed" ? <Tag label="installed" /> : null}
          </View>
          <Text {...DIM} marginTop={1}>
            {duck.title}
          </Text>
        </View>
      </View>

      <View flexDirection="row" alignItems="center" gap={1}>
        <IconButton
          glyph={starred ? "★" : "☆"}
          label={`${starred ? "unstar" : "star"} ${duck.name}`}
          active={starred}
          disabled={busy}
          onPress={onStar}
          color={starred ? palette.syn : palette.faint}
        />
        <IconButton glyph="↓" label={`export ${duck.name}`} disabled={busy} onPress={onExport} />
        {inRoom ? (
          <IconButton glyph="×" label={`remove ${duck.name} from the room`} disabled={busy} onPress={onRemove} />
        ) : (
          <IconButton glyph="+" label={`add ${duck.name} to the room`} disabled={busy} onPress={onAdd} />
        )}
      </View>
    </View>
  )
}

/**
 * The library pane (§3, §9): every duck the project knows, which of them the
 * open room runs, the skills installed, and the plugins loaded. A duck is a
 * document; this lists it and hands the intent back to the app.
 */
export function LibraryPane({
  ducks,
  roomDuckIds,
  skills,
  plugins,
  busy,
  onEdit,
  onCreate,
  onAddToRoom,
  onRemoveFromRoom,
  onExport,
  onCreateSkill,
}: LibraryPaneProps) {
  /** Stars are one person's mark on a duck, so they never leave this pane. */
  const [starred, setStarred] = useState<readonly string[]>([])
  const [creating, setCreating] = useState(false)
  const [skillName, setSkillName] = useState("")
  const [skillDescription, setSkillDescription] = useState("")

  const toggleStar = (duckId: string) => {
    setStarred((prev) => (prev.includes(duckId) ? prev.filter((id) => id !== duckId) : [...prev, duckId]))
  }

  const createSkill = () => {
    const name = skillName.trim()
    if (name === "") return
    onCreateSkill(name, skillDescription.trim())
    setSkillName("")
    setSkillDescription("")
    setCreating(false)
  }

  return (
    <View flexDirection="column" flex={1} minHeight={0}>
      <View
        flexDirection="row"
        alignItems="center"
        justifyContent="space-between"
        gap={8}
        paddingHorizontal={8}
        paddingBottom={6}
      >
        <Text {...KICKER}>library</Text>
        <View
          {...pressable(() => {
            if (!busy) onCreate()
          }, "create a duck")}
          aria-disabled={busy}
          width={22}
          height={22}
          alignItems="center"
          justifyContent="center"
          borderWidth={1}
          borderColor={{ default: palette.line2, hover: palette.accent }}
          borderRadius={6}
          backgroundColor={palette.card}
          opacity={busy ? 0.45 : 1}
        >
          <Text fontFamily="mono" fontSize={13} lineHeight="13px" fontWeight="600" color={palette.muted}>
            +
          </Text>
        </View>
      </View>

      <Text {...NOTE} marginHorizontal={8} marginBottom={8}>
        System ducks ship with duck. Algorithm ducks install from the marketplace. Open a row to edit it.
      </Text>

      <View role="list" aria-label="ducks" flexDirection="column" gap={2}>
        {ducks.length === 0 ? (
          <Text {...EMPTY}>no ducks yet — create one</Text>
        ) : (
          ducks.map((duck) => (
            <DuckRow
              key={duck.id}
              duck={duck}
              inRoom={roomDuckIds.includes(duck.id)}
              starred={starred.includes(duck.id)}
              busy={busy}
              onEdit={() => onEdit(duck.id)}
              onAdd={() => onAddToRoom(duck.id)}
              onRemove={() => onRemoveFromRoom(duck.id)}
              onStar={() => toggleStar(duck.id)}
              onExport={() => onExport(duck.id)}
            />
          ))
        )}
      </View>

      <Section
        kicker="skills"
        action={
          <View
            {...pressable(() => setCreating((open) => !open), creating ? "close the skill form" : "new skill", creating)}
            borderRadius={5}
            paddingVertical={3}
            paddingHorizontal={5}
            backgroundColor={{ hover: palette.line }}
          >
            <Text {...LINK} color={creating ? palette.accentDark : palette.muted}>
              {creating ? "close" : "+ skill"}
            </Text>
          </View>
        }
      >
        <View role="list" aria-label="installed skills">
          {skills.length === 0 ? (
            <Text {...EMPTY}>no skills installed</Text>
          ) : (
            skills.map((skill, index) => (
              <View
                key={skill.name}
                role="listitem"
                flexDirection="column"
                paddingVertical={5}
                paddingHorizontal={8}
                borderTopWidth={index === 0 ? 0 : 1}
                borderTopColor={palette.line}
              >
                <Text {...MONO}>{skill.name}</Text>
                {skill.description === "" ? null : (
                  <Text {...DIM} marginTop={1}>
                    {skill.description}
                  </Text>
                )}
              </View>
            ))
          )}
        </View>

        {creating ? (
          <View marginTop={8} paddingHorizontal={8} gap={6}>
            <TextArea
              {...FIELD}
              aria-label="skill name"
              placeholder="skill name"
              value={skillName}
              onChangeText={setSkillName}
              rows={1}
              width="100%"
            />
            <TextArea
              {...FIELD}
              aria-label="skill description"
              placeholder="what it teaches, in one line"
              value={skillDescription}
              onChangeText={setSkillDescription}
              rows={1}
              width="100%"
            />
            <View flexDirection="row" alignItems="center" gap={8}>
              <View
                {...pressable(() => {
                  if (!busy) createSkill()
                }, "create the skill")}
                aria-disabled={busy}
                borderWidth={1}
                borderColor={{ default: palette.accentLine, hover: palette.accent }}
                borderRadius={7}
                backgroundColor={palette.accentSoft}
                paddingVertical={6}
                paddingHorizontal={9}
                opacity={busy ? 0.5 : 1}
              >
                <Text {...CHIP} fontSize={9} lineHeight="9px" color={palette.accentDark}>
                  create
                </Text>
              </View>
            </View>
          </View>
        ) : null}
      </Section>

      <Section kicker="plugins">
        <View role="list" aria-label="loaded plugins">
          {plugins.length === 0 ? (
            <Text {...EMPTY}>no plugins installed</Text>
          ) : (
            plugins.map((plugin, index) => (
              <View
                key={plugin.id}
                role="listitem"
                flexDirection="row"
                alignItems="center"
                gap={6}
                paddingVertical={5}
                paddingHorizontal={8}
                borderTopWidth={index === 0 ? 0 : 1}
                borderTopColor={palette.line}
              >
                <Text {...MONO} flexShrink={1}>
                  {plugin.id}
                </Text>
                <Text {...META}>{plugin.version}</Text>
                {plugin.enabled ? null : <Tag label="off" />}
              </View>
            ))
          )}
        </View>
      </Section>
    </View>
  )
}
