import { cloneElement, isValidElement, useState, type ReactNode } from "react"
import { Input, Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import { Avatar, initials, TINT_COLORS, type Tint } from "./Avatar"
import { pressable, switchable } from "./pressable"

export type DuckDraft = {
  name: string
  title: string
  description: string
  color: string
  /** What runs the turn: `model`, or the id of a driver a plugin registered. */
  driver: string
  instructions: string
  replyStyle: string
  memories: string
  capabilities: string[]
  /** A capability's own config, as JSON text (§3). */
  configs: Record<string, string>
  modelProvider: string
  modelName: string
  thinking: "" | "low" | "medium" | "high"
  blind: boolean
  /** One skill id or path per line. */
  skills: string
  /** The default routine's file patterns, one per line. */
  caresAbout: string
  /** One routine per line: `name | instruction | file <pattern>` (§3). */
  routines: string
  /** The tab types the duck may own, comma separated. */
  tabTypes: string
  tabMax: number
  maxTurns: number
  duckCallDepth: number
  turnTimeoutMs: number
  budgetUsd: number
  reserveTokens: number
  keepRecentTokens: number
}

export type DuckSheetProps = {
  open: boolean
  editing: boolean
  draft: DuckDraft
  /** Every capability id the project's ducks grant, read from their specs (§3). */
  capabilityIds: readonly string[]
  /** Every tab type the project's plugins and tabs draw, read from the core (§2, §6). */
  tabTypes: readonly string[]
  onChange: (patch: Partial<DuckDraft>) => void
  onSave: () => void
  onCancel: () => void
}


const TINTS: Tint[] = ["duck", "syn", "dat", "wat", "can", "htm", "tra", "edg", "arc"]
const THINKING: Array<"" | "low" | "medium" | "high"> = ["", "low", "medium", "high"]

const FIELD = {
  width: "100%",
  fontFamily: "sans",
  fontSize: 13,
  lineHeight: "19.5px",
  color: palette.ink,
  backgroundColor: palette.card,
  borderWidth: 1,
  borderColor: palette.line2,
  borderRadius: 9,
  paddingHorizontal: 10,
  paddingVertical: 8,
  outline: "none",
} as const

const AREA = { ...FIELD, fontSize: 12.5, lineHeight: "18.75px" } as const

const LABEL = {
  fontFamily: "mono",
  fontSize: 8.5,
  lineHeight: "8.5px",
  fontWeight: "600",
  letterSpacing: 0.94,
  textTransform: "uppercase",
  color: palette.faint,
} as const

const KICKER = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "12.35px",
  fontWeight: "600",
  letterSpacing: 1.33,
  textTransform: "uppercase",
  color: palette.faint,
} as const

const CARD_KICKER = {
  fontFamily: "mono",
  fontSize: 8.5,
  lineHeight: "8.5px",
  fontWeight: "600",
  letterSpacing: 1.02,
  textTransform: "uppercase",
  color: palette.faint,
} as const

const CARD = {
  backgroundColor: palette.card,
  borderWidth: 1,
  borderColor: palette.line,
  borderRadius: 12,
  paddingVertical: 12,
  paddingHorizontal: 13,
} as const

/**
 * A labelled field: the label is also the control's name in the accessibility
 * tree, so a screen reader reads the field instead of announcing an input. A
 * control that already carries its own name keeps it.
 */
function Field({ label, children }: { label: string; children: ReactNode }) {
  const named =
    isValidElement<{ "aria-label"?: string }>(children) && children.props["aria-label"] === undefined
      ? cloneElement(children, { "aria-label": label })
      : children
  return (
    <View flexDirection="column" gap={6}>
      <Text {...LABEL}>{label}</Text>
      {named}
    </View>
  )
}

/**
 * The duck sheet: a duck's whole definition — name, instruction, what runs it,
 * the capabilities it is granted and the tabs it may publish. It holds no state
 * but the capability id being typed.
 */
export function DuckSheet({
  open,
  editing,
  draft,
  capabilityIds,
  tabTypes,
  onChange,
  onSave,
  onCancel,
}: DuckSheetProps) {
  const [adding, setAdding] = useState("")
  if (!open) return null

  const tint = TINTS.find((value) => value === draft.color) ?? "duck"
  const wordCount = draft.instructions.split(/\s+/).filter(Boolean).length
  const memoryCount = draft.memories.split("\n").filter((line) => line.trim() !== "").length
  const canSave = draft.name.trim() !== ""

  // The ids the sheet offers: what the project grants, plus anything this draft
  // already names, so a capability never disappears from its own editor.
  const offered = [...new Set([...capabilityIds, ...draft.capabilities])].sort()
  const named = draft.tabTypes
    .split(",")
    .map((type) => type.trim())
    .filter(Boolean)

  const toggleCapability = (id: string) => {
    const next = draft.capabilities.includes(id)
      ? draft.capabilities.filter((value) => value !== id)
      : [...draft.capabilities, id]
    onChange({ capabilities: next })
  }

  const grant = () => {
    const id = adding.trim()
    setAdding("")
    if (id === "" || draft.capabilities.includes(id)) return
    onChange({ capabilities: [...draft.capabilities, id] })
  }

  const toggleTabType = (type: string) => {
    const next = named.includes(type)
      ? named.filter((value) => value !== type)
      : [...named, type]
    onChange({ tabTypes: next.join(", ") })
  }

  return (
    <View
      position="fixed"
      top={0}
      right={0}
      bottom={0}
      width={432}
      maxWidth="100vw"
      zIndex={42}
      flexDirection="column"
      backgroundColor={palette.paper}
      borderLeftWidth={1}
      borderLeftColor={palette.line2}
      boxShadow="-42px 0 72px -52px rgba(33,29,22,.6)"
    >
      <View
        flexDirection="row"
        alignItems="flex-start"
        justifyContent="space-between"
        gap={12}
        paddingTop={13}
        paddingHorizontal={15}
        paddingBottom={12}
        borderTopWidth={3}
        borderTopColor={palette.accent}
        borderBottomWidth={1}
        borderBottomColor={palette.line2}
        backgroundColor="#f2eee4"
      >
        <View flex={1} minWidth={0}>
          <View flexDirection="row" alignItems="center" gap={5}>
            <Text {...KICKER}>{editing ? `edit duck · ${draft.name}` : "new duck"}</Text>
            <View
              borderWidth={1}
              borderColor={palette.accentLine}
              borderRadius={3}
              paddingVertical={2}
              paddingHorizontal={4}
              backgroundColor={palette.accentSoft}
            >
              <Text
                fontFamily="mono"
                fontSize={7.5}
                lineHeight="7.5px"
                fontWeight="600"
                letterSpacing={0.53}
                textTransform="uppercase"
                color={palette.accentDark}
              >
                {editing ? "saved duck" : "new duck"}
              </Text>
            </View>
          </View>
          <Text
            marginTop={4}
            fontFamily="mono"
            fontSize={9.5}
            lineHeight="13.3px"
            letterSpacing={0.38}
            fontWeight="500"
            color={palette.faint}
          >
            {`${draft.title || "no title yet"} · ${wordCount} words of instruction`}
          </Text>
        </View>

        <View
          {...pressable(onCancel, "close")}
          borderWidth={1}
          borderColor={palette.line2}
          borderRadius={5}
          paddingVertical={5}
          paddingHorizontal={6}
          backgroundColor="#fff"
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

      <View flex={1} overflow="auto" paddingTop={16} paddingHorizontal={15} paddingBottom={44}>
        <View flexDirection="row" alignItems="flex-start" gap={12} marginTop={6} paddingBottom={14}>
          {/* Avatar has no 42px size, so the hero chip is the sheet's own size of the same tint. */}
          <View
            width={42}
            height={42}
            borderRadius={13}
            borderWidth={1}
            borderColor={TINT_COLORS[tint].borderColor}
            backgroundColor={TINT_COLORS[tint].background}
            alignItems="center"
            justifyContent="center"
            flexShrink={0}
          >
            <Text
              fontFamily="mono"
              fontSize={15}
              lineHeight="15px"
              fontWeight="600"
              letterSpacing={0.3}
              color={TINT_COLORS[tint].color}
            >
              {initials(draft.name || "duck")}
            </Text>
          </View>

          <View flex={1} minWidth={0}>
            <Text {...KICKER}>{editing ? `edit duck · ${draft.name}` : "new duck"}</Text>
            <Text
              marginTop={5}
              fontFamily="serif"
              fontSize={22}
              lineHeight="25.3px"
              fontWeight="500"
              letterSpacing={-0.33}
              color={palette.ink}
            >
              {editing ? draft.name : "Give a duck one job."}
            </Text>
            <Text marginTop={8} maxWidth="62ch" fontSize={11.5} lineHeight="18.4px" color={palette.muted}>
              A blind duck: name, one instruction, a reply shape, and the tabs it may publish.
            </Text>
          </View>
        </View>

        <View flexDirection="column" gap={16} marginTop={16}>
          <View flexDirection="column" gap={15}>
            <Field label="name">
              <Input
                {...FIELD}
                aria-label="name"
                value={draft.name}
                onChangeText={(name) => onChange({ name })}
                placeholder="reviewer"
              />
            </Field>

            <Field label="title">
              <Input
                {...FIELD}
                aria-label="title"
                value={draft.title}
                onChangeText={(title) => onChange({ title })}
                placeholder="the one who reads the diff"
              />
            </Field>

            <Field label="description">
              <TextArea
                {...AREA}
                aria-label="description"
                value={draft.description}
                onChangeText={(description) => onChange({ description })}
                placeholder="what this duck does, in one line the room can read"
                rows={2}
                minHeight={56}
                style={{ resize: "vertical" }}
              />
            </Field>

            <Field label="color">
              <View flexDirection="row" alignItems="center" gap={9} paddingVertical={5}>
                {TINTS.map((value) => (
                  <View
                    key={value}
                    {...pressable(() => onChange({ color: value }), `color ${value}`, draft.color === value)}
                    width={19}
                    height={19}
                    borderRadius={9.5}
                    backgroundColor={TINT_COLORS[value].background}
                    boxShadow={
                      draft.color === value
                        ? `0 0 0 2px ${palette.paper}, 0 0 0 3.5px #4a4438`
                        : "0 0 0 1px rgba(0,0,0,.08)"
                    }
                  />
                ))}
              </View>
            </Field>

            <Field label="instructions">
              <TextArea
                {...AREA}
                aria-label="instructions"
                value={draft.instructions}
                onChangeText={(instructions) => onChange({ instructions })}
                placeholder="the single direct instruction this duck receives"
                rows={3}
                minHeight={56}
                style={{ resize: "vertical" }}
              />
            </Field>

            <Field label="replies">
              <Input
                {...FIELD}
                aria-label="replies"
                value={draft.replyStyle}
                onChangeText={(replyStyle) => onChange({ replyStyle })}
                placeholder="one line back, always"
              />
            </Field>

            <Field label="memory">
              <TextArea
                {...AREA}
                aria-label="memory"
                value={draft.memories}
                onChangeText={(memories) => onChange({ memories })}
                placeholder={`${memoryCount} memories — one per line`}
                rows={3}
                minHeight={56}
                style={{ resize: "vertical" }}
              />
            </Field>
          </View>

          <View {...CARD}>
            <Text {...CARD_KICKER} marginBottom={9}>
              runs on
            </Text>

            <View marginBottom={10}>
              <Field label="driver">
                <Input
                  {...FIELD}
                  aria-label="driver"
                  value={draft.driver}
                  onChangeText={(driver) => onChange({ driver })}
                  placeholder="model"
                />
              </Field>
            </View>

            <View flexDirection="row" gap={10}>
              <View flex={1}>
                <Field label="provider">
                  <Input
                    {...FIELD}
                    aria-label="provider"
                    value={draft.modelProvider}
                    onChangeText={(modelProvider) => onChange({ modelProvider })}
                    placeholder="the app default"
                  />
                </Field>
              </View>
              <View flex={1}>
                <Field label="model">
                  <Input
                    {...FIELD}
                    aria-label="model"
                    value={draft.modelName}
                    onChangeText={(modelName) => onChange({ modelName })}
                    placeholder="the app default"
                  />
                </Field>
              </View>
            </View>

            <View marginTop={12}>
              <Field label="thinking">
                <View flexDirection="row" gap={5}>
                  {THINKING.map((level) => {
                    const on = draft.thinking === level
                    return (
                      <View
                        key={level === "" ? "default" : level}
                        {...pressable(() => onChange({ thinking: level }), `think ${level}`, on)}
                        borderWidth={1}
                        borderColor={on ? palette.accentLine : palette.line2}
                        backgroundColor={on ? palette.accentSoft : palette.card}
                        borderRadius={7}
                        paddingVertical={6}
                        paddingHorizontal={9}
                      >
                        <Text
                          fontFamily="mono"
                          fontSize={9}
                          lineHeight="9px"
                          fontWeight="600"
                          letterSpacing={0.54}
                          textTransform="uppercase"
                          color={on ? palette.accentDark : palette.faint}
                        >
                          {level === "" ? "default" : level}
                        </Text>
                      </View>
                    )
                  })}
                </View>
              </Field>
            </View>

            <View
              {...pressable(() => onChange({ blind: !draft.blind }), "blind duck", draft.blind)}
              flexDirection="row"
              alignItems="center"
              gap={9}
              marginTop={13}
              paddingTop={10}
              borderWidth={0}
              borderTopWidth={1}
              borderTopColor={palette.line}
              borderStyle="dashed"
            >
              <View
                width={15}
                height={15}
                alignItems="center"
                justifyContent="center"
                borderWidth={1}
                borderColor={draft.blind ? palette.accent : palette.line2}
                borderRadius={4}
                backgroundColor={draft.blind ? palette.accent : "#fff"}
              >
                {draft.blind ? (
                  <View width={7} height={3.5} marginTop={-1} borderLeftWidth={1.6} borderBottomWidth={1.6} borderColor="#fff" rotate="-45deg" />
                ) : null}
              </View>
              <View flex={1} minWidth={0}>
                <Text fontSize={11.5} lineHeight="15px" fontWeight="600" color={palette.ink}>
                  blind
                </Text>
                <Text fontSize={10.5} lineHeight="15.75px" color={palette.faint}>
                  never reads the code or the thread; answers one message
                </Text>
              </View>
            </View>
          </View>

          <View {...CARD}>
            <Text {...CARD_KICKER} marginBottom={9}>
              files, skills and tabs
            </Text>

            <View flexDirection="column" gap={11}>
              <Field label="skills, one per line">
                <TextArea
                  {...AREA}
                  aria-label="skills"
                  value={draft.skills}
                  onChangeText={(skills) => onChange({ skills })}
                  placeholder="go-loop"
                  rows={2}
                  minHeight={44}
                  style={{ resize: "vertical" }}
                />
              </Field>

              <Field label="cares about, one pattern per line">
                <TextArea
                  {...AREA}
                  aria-label="cares about"
                  value={draft.caresAbout}
                  onChangeText={(caresAbout) => onChange({ caresAbout })}
                  placeholder="**/*.go"
                  rows={2}
                  minHeight={44}
                  style={{ resize: "vertical" }}
                />
              </Field>

              <Field label="routines, one per line">
                <TextArea
                  {...AREA}
                  aria-label="routines"
                  value={draft.routines}
                  onChangeText={(routines) => onChange({ routines })}
                  placeholder="walk the loop | show both hands | file **/*.go"
                  rows={2}
                  minHeight={44}
                  style={{ resize: "vertical" }}
                />
              </Field>

              <View flexDirection="row" gap={10}>
                <View flex={1}>
                  <Field label="tab types">
                    <Input
                      {...FIELD}
                      aria-label="tab types"
                      value={draft.tabTypes}
                      onChangeText={(tabTypes) => onChange({ tabTypes })}
                      placeholder="canvas, markdown"
                    />
                  </Field>
                  {tabTypes.length === 0 ? null : (
                    <View flexDirection="row" gap={5} flexWrap="wrap">
                      {tabTypes.map((type) => {
                        const on = named.includes(type)
                        return (
                          <View
                            key={type}
                            {...switchable(() => toggleTabType(type), `tab type ${type}`, on)}
                            borderWidth={1}
                            borderColor={on ? palette.accentLine : palette.line2}
                            backgroundColor={on ? palette.accentSoft : palette.card}
                            borderRadius={7}
                            paddingVertical={4}
                            paddingHorizontal={7}
                          >
                            <Text
                              fontFamily="mono"
                              fontSize={8.5}
                              lineHeight="8.5px"
                              fontWeight="600"
                              letterSpacing={0.51}
                              textTransform="uppercase"
                              color={on ? palette.accentDark : palette.faint}
                            >
                              {type}
                            </Text>
                          </View>
                        )
                      })}
                    </View>
                  )}
                </View>
                <View width={78}>
                  <Field label="max tabs">
                    <Input
                      {...FIELD}
                      aria-label="max tabs"
                      value={String(draft.tabMax)}
                      onChangeText={(text) => onChange({ tabMax: Number(text) || 0 })}
                    />
                  </Field>
                </View>
              </View>
            </View>
          </View>

          <View {...CARD}>
            <Text {...CARD_KICKER} marginBottom={9}>
              limits · loop bounds, not permissions
            </Text>

            <View display="grid" gridTemplateColumns="1fr 1fr" gap={10}>
              {(
                [
                  ["max turns", "maxTurns", draft.maxTurns],
                  ["duck call depth", "duckCallDepth", draft.duckCallDepth],
                  ["turn timeout ms", "turnTimeoutMs", draft.turnTimeoutMs],
                  ["budget usd", "budgetUsd", draft.budgetUsd],
                  ["reserve tokens", "reserveTokens", draft.reserveTokens],
                  ["keep recent tokens", "keepRecentTokens", draft.keepRecentTokens],
                ] as const
              ).map(([label, key, value]) => (
                <Field key={key} label={label}>
                  <Input
                    {...FIELD}
                    aria-label={label}
                    value={String(value)}
                    onChangeText={(text) => onChange({ [key]: Number(text) || 0 })}
                  />
                </Field>
              ))}
            </View>
          </View>

          <View {...CARD}>
            <Text {...CARD_KICKER} marginBottom={9}>
              knows
            </Text>

            <View
              flexDirection="row"
              alignItems="center"
              gap={9}
              paddingTop={2}
              paddingBottom={9}
              borderBottomWidth={1}
              borderBottomColor={palette.line}
            >
              <Avatar size="sm" name={draft.name || "duck"} tint={tint} />
              <View flex={1} minWidth={0}>
                <Text fontSize={12} lineHeight="14.4px" fontWeight="600" color={palette.ink}>
                  {draft.name || "new duck"}
                </Text>
                <Text marginTop={2} fontSize={10.5} color={palette.faint}>
                  {draft.title || "one direct instruction"}
                </Text>
              </View>
              <Text
                marginLeft="auto"
                fontFamily="mono"
                fontSize={9}
                lineHeight="9px"
                fontWeight="500"
                letterSpacing={0.54}
                color={palette.faint}
              >
                {`${memoryCount} mem`}
              </Text>
            </View>

            <View flexDirection="column" gap={7} marginTop={9}>
              {[
                ["◆", "instructions"],
                ["◇", `${memoryCount} memories`],
                ["✦", `${draft.capabilities.length} skills`],
                ["✎", `${wordCount} words of instruction`],
              ].map(([glyph, line]) => (
                <View key={line} flexDirection="row" alignItems="center" gap={8}>
                  <Text fontSize={10} color={palette.faint}>
                    {glyph}
                  </Text>
                  <Text fontSize={11.5} color={palette.muted}>
                    {line}
                  </Text>
                </View>
              ))}
            </View>
          </View>

          <View {...CARD}>
            <Text {...CARD_KICKER} marginBottom={9}>
              capabilities · granted in this project
            </Text>

            <View flexDirection="column">
              {offered.length === 0 ? (
                <Text fontSize={10.5} lineHeight="16.8px" color={palette.faint}>
                  no capability is registered in this project yet
                </Text>
              ) : null}
              {offered.map((id) => {
                const on = draft.capabilities.includes(id)
                return (
                  <View
                    key={id}
                    {...switchable(() => toggleCapability(id), `capability ${id}`, on)}
                    flexDirection="row"
                    alignItems="center"
                    gap={9}
                    paddingVertical={8}
                    borderWidth={0}
                    borderBottomWidth={1}
                    borderBottomColor={palette.line}
                    borderStyle="dashed"
                  >
                    <View
                      width={14}
                      height={14}
                      alignItems="center"
                      justifyContent="center"
                      borderWidth={1}
                      borderColor={on ? palette.accent : palette.line2}
                      borderRadius={4}
                      backgroundColor={on ? palette.accent : "#fff"}
                    >
                      {on ? (
                        <View
                          width={6}
                          height={3}
                          marginTop={-1}
                          borderLeftWidth={1.6}
                          borderBottomWidth={1.6}
                          borderColor="#fff"
                          rotate="-45deg"
                        />
                      ) : null}
                    </View>
                    <Text
                      fontFamily="mono"
                      fontSize={9}
                      lineHeight="13.5px"
                      fontWeight="600"
                      letterSpacing={0.72}
                      textTransform="uppercase"
                      color={palette.ink}
                    >
                      {id}
                    </Text>
                  </View>
                )
              })}
            </View>

            <View flexDirection="row" gap={8} marginTop={10} alignItems="flex-end">
              <View flex={1}>
                <Field label="add a capability id">
                  <Input
                    {...FIELD}
                    aria-label="add a capability id"
                    value={adding}
                    onChangeText={setAdding}
                    onSubmitEditing={grant}
                    placeholder="blocks"
                  />
                </Field>
              </View>
              <View
                {...pressable(grant, "add the capability")}
                borderWidth={1}
                borderColor={palette.line2}
                borderRadius={8}
                paddingVertical={8}
                paddingHorizontal={10}
              >
                <Text fontFamily="mono" fontSize={9} fontWeight="600" textTransform="uppercase" color={palette.muted}>
                  add
                </Text>
              </View>
            </View>

            {draft.capabilities.length === 0 ? null : (
              <View flexDirection="column" gap={10} marginTop={11}>
                {draft.capabilities.map((id) => (
                  <Field key={id} label={`${id} config`}>
                    <Input
                      {...FIELD}
                      aria-label={`${id} config`}
                      value={draft.configs[id] ?? "{}"}
                      onChangeText={(text) => onChange({ configs: { ...draft.configs, [id]: text } })}
                      placeholder="{}"
                    />
                  </Field>
                ))}
              </View>
            )}

            <Text marginTop={10} fontSize={10.5} lineHeight="16.8px" color={palette.faint}>
              A capability is a tab the duck may create and edit. The ids above are the ones this
              project&apos;s ducks grant; a config is that capability&apos;s own JSON.
            </Text>
          </View>

          <View flexDirection="row" gap={8} flexWrap="wrap">
            <View
              {...(canSave ? pressable(onSave, "save duck") : {})}
              alignItems="center"
              justifyContent="center"
              borderRadius={8}
              paddingVertical={9}
              paddingHorizontal={13}
              backgroundColor={palette.accent}
              opacity={canSave ? 1 : 0.5}
            >
              <Text
                fontFamily="mono"
                fontSize={10}
                lineHeight="10px"
                fontWeight="600"
                letterSpacing={0.6}
                textTransform="uppercase"
                color="#fff"
              >
                {editing ? "save changes" : "add duck"}
              </Text>
            </View>

            <View
              {...pressable(onCancel, "cancel")}
              alignItems="center"
              justifyContent="center"
              borderRadius={8}
              paddingVertical={9}
              paddingHorizontal={13}
              borderWidth={1}
              borderColor={palette.line2}
              backgroundColor={palette.card}
            >
              <Text
                fontFamily="mono"
                fontSize={10}
                lineHeight="10px"
                fontWeight="600"
                letterSpacing={0.6}
                textTransform="uppercase"
                color={palette.muted}
              >
                cancel
              </Text>
            </View>
          </View>
        </View>
      </View>
    </View>
  )
}
