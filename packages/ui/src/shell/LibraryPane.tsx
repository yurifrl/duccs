import type { InstalledPlugin, InstalledSkill } from "@duck/contracts"
import { useState, type ReactNode } from "react"
import { Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import { pressable } from "./pressable"

export type LibraryPaneProps = {
  skills: readonly InstalledSkill[]
  plugins: readonly InstalledPlugin[]
  busy: boolean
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

/**
 * The library pane (§3, §9): the skills installed and the plugins loaded. The ducks themselves are
 * listed beside it, in the sidebar, where each is opened and switched on or off; which ducks a
 * channel runs is managed in that channel.
 */
export function LibraryPane({ skills, plugins, busy, onCreateSkill }: LibraryPaneProps) {
  const [creating, setCreating] = useState(false)
  const [skillName, setSkillName] = useState("")
  const [skillDescription, setSkillDescription] = useState("")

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
      <Text {...KICKER} marginHorizontal={8} marginBottom={6}>
        library
      </Text>
      <Text {...NOTE} marginHorizontal={8} marginBottom={8}>
        What your ducks can be taught and what the app is extended with. Ducks are in their own list, under “ducks”.
      </Text>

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
