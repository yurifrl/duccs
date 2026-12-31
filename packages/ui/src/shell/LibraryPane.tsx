import type { InstalledPlugin, InstalledSkill } from "@duck/contracts"
import { useState } from "react"
import { Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import { Avatar } from "./Avatar"
import { libraryGroups, type LibraryDuck } from "./DuckRow"
import { Card, CardRow, Chevron, EMPTY, FIELD, META, MONO, NOTE, Pill, PrimaryButton, Section, TITLE, Verb } from "./page-parts"

export type LibraryPaneProps = {
  ducks: readonly LibraryDuck[]
  onOpenDuck: (id: string) => void
  skills: readonly InstalledSkill[]
  plugins: readonly InstalledPlugin[]
  busy: boolean
  onCreateSkill?: (name: string, description: string) => void
}

function DuckChoices({
  heading, ducks, onOpenDuck,
}: Pick<LibraryPaneProps, "ducks" | "onOpenDuck"> & { heading: string }) {
  if (!ducks.length) return null
  return (
    <Section kicker={heading}>
      <View
        role="list"
        aria-label={heading}
        display="grid"
        gridTemplateColumns={{ default: "repeat(2, minmax(0, 1fr))", narrow: "minmax(0, 1fr)" }}
        gap={12}
      >
        {ducks.map((duck) => (
          <Card key={duck.id}>
            <CardRow first press={{ label: `View ${duck.name}`, run: () => onOpenDuck(duck.id) }}>
              <Avatar size="profile" name={duck.name} tint={duck.tint} />
              <View flex={1} minWidth={0} gap={4}>
                <Text {...TITLE} numberOfLines={1}>{duck.name}</Text>
                <Text {...NOTE} color={palette.muted} fontSize={12} lineHeight="18px" numberOfLines={3}>
                  {duck.description.trim() || duck.title}
                </Text>
              </View>
              <Chevron />
            </CardRow>
          </Card>
        ))}
      </View>
    </Section>
  )
}

/** Pick a duck by what it does. Each channel manages its own roster. */
export function LibraryPane({ ducks, onOpenDuck, skills, plugins, busy, onCreateSkill }: LibraryPaneProps) {
  const { builtIn, personal } = libraryGroups(ducks)
  const [creating, setCreating] = useState(false)
  const [skillName, setSkillName] = useState("")
  const [skillDescription, setSkillDescription] = useState("")

  const createSkill = () => {
    const name = skillName.trim()
    if (name === "") return
    onCreateSkill?.(name, skillDescription.trim())
    setSkillName("")
    setSkillDescription("")
    setCreating(false)
  }

  return (
    <View flexDirection="column" paddingBottom={32}>
      <Text role="heading" aria-level={1} {...TITLE} fontSize={24} lineHeight="32px">
        Duck library
      </Text>
      <Text {...NOTE} fontSize={13} lineHeight="19px" marginTop={6} color={palette.muted}>
        {builtIn.length > 0
          ? "Open a built-in duck to see its instructions or customize a copy. Choose who joins each channel in Channel ducks."
          : "Create a duck or import a JSON or YAML definition. Choose who joins each channel in Channel ducks."}
      </Text>
      <DuckChoices heading="Built-in ducks" ducks={builtIn} onOpenDuck={onOpenDuck} />
      <DuckChoices heading="My ducks" ducks={personal} onOpenDuck={onOpenDuck} />

      {(onCreateSkill || skills.length > 0) && <Section
        kicker="skills"
        action={onCreateSkill && (
          <Verb
            label={creating ? "close the skill form" : "new skill"}
            disabled={busy}
            onPress={() => setCreating((open) => !open)}
          />
        )}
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
                <Text {...MONO} numberOfLines={1}>{skill.name}</Text>
                {skill.description === "" ? null : (
                  <Text {...NOTE} numberOfLines={1} marginTop={1}>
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
            <PrimaryButton label="Create skill" disabled={busy || !skillName.trim()} onPress={createSkill} />
          </View>
        ) : null}
      </Section>}

      {plugins.length > 0 && (
        <Section kicker="plugins">
          <Card list="loaded plugins">
            {plugins.map((plugin, index) => (
              <CardRow key={plugin.id} first={index === 0}>
                <Text {...MONO} flexShrink={1} numberOfLines={1}>{plugin.id}</Text>
                <Text {...META}>{plugin.version}</Text>
                {!plugin.enabled && <Pill label="off" />}
              </CardRow>
            ))}
          </Card>
        </Section>
      )}
    </View>
  )
}
