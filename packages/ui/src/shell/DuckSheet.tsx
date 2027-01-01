import type {
  DuckLimits,
  GrantedCapability,
  MemoryEntry,
  ModelRef,
  Provider,
  RegisteredCapability,
  DuckTabs,
  Routine,
  StorageMode,
  Trigger,
} from "@duck/contracts"
import { isTriggerAvailable, MODEL_DRIVER_ID } from "@duck/contracts"
import { useEffect, useState, type ReactNode } from "react"
import { Text, TextArea, View } from "tamagui"

import { pageGutter, palette } from "../theme"
import { Avatar, TINT_COLORS, type Tint } from "./Avatar"
import { Markdown } from "../marks"
import { Card, CloseButton, META, NAME, ProviderMark, CHIP, NOTE, KICKER, LABEL, Field, FIELD } from "./page-parts"
import { PromptEditor } from "./PromptEditor"
import { pressable, switchable } from "./pressable"
import { CapabilitySettings } from "./CapabilitySettings"

/**
 * A duck's whole definition, as the sheet edits it (§3): one versioned document,
 * data rather than code. The draft retains unknown capabilities and old page names.
 */
export type DuckDraft = {
  id: string
  name: string
  title: string
  description: string
  color: string
  origin: "installed" | "custom"
  /** Separate from channel membership. Saving edits preserves the library switch. */
  enabled?: boolean
  /**
   * Set only on a duck that is code, and shown but not edited: a model duck's driver follows the
   * provider its model names, so it carries none (§3).
   */
  driver: string | undefined
  instructions: string
  replyStyle: string
  blind: boolean
  model: ModelRef | undefined
  skills: string[]
  capabilities: GrantedCapability[]
  /** Unresolved names from older definitions. New values belong to grants. */
  legacyTabs: DuckTabs
  caresAbout: string[]
  /** Whether it wakes on other ducks' messages, and whether its own may wake them (§4); both off unless set. */
  wakesOnDucks: boolean
  wakesDucks: boolean
  routines: Routine[]
  limits: DuckLimits
}

/** Memories are stored separately and remain editable for a built-in duck. */
type DuckMemories = {
  memories: readonly MemoryEntry[]
  onMemories: (entries: MemoryEntry[]) => void
}

/** A read-only definition can be added from the market or copied from a built-in duck. */
type SheetMode =
  | (DuckMemories & {
      readOnly?: false
      versions: readonly number[]
      onChange: (patch: Partial<DuckDraft>) => void
      onSave: () => void
      onExport: () => void
      onRollback: (version: number) => void
    })
  | (DuckMemories & { readOnly: true; onCustomize: () => void })
  | { readOnly: true; onAdd: () => void }

export type DuckSheetProps = {
  draft: DuckDraft
  storageMode?: StorageMode
  /** The capabilities the host registered; the sheet hardcodes none of them (§3). */
  capabilities: readonly RegisteredCapability[]
  /** Every skill the project installed, offered beside the duck's own (§7). */
  skills: readonly string[]
  /** The providers a model picker may offer, already filtered by the settings (§3). */
  providers: readonly Provider[]
  /** The config each newly granted capability starts from, by capability id (§3, §11). */
  capabilityDefaults: Readonly<Record<string, unknown>>

  busy: boolean
  /** Opens the direct message with this duck. Absent while there is no saved duck to write to. */
  onMessage?: () => void
  onCancel: () => void
  /**
   * `sheet` slides over the channel it was opened from; `page` takes the whole main column, for
   * editing a duck from the library, where the prompt gets the room of a page; `dialog` is a wide
   * card over the dimmed app, listing the sections and showing one at a time.
   */
  layout?: "sheet" | "page" | "dialog"
} & SheetMode

const TINTS: Tint[] = (Object.keys(TINT_COLORS) as Tint[]).filter((tint) => tint !== "you")

/** How hard it thinks, as the picker and the Model row spell it: one spelling, so the row reads as prose. */
const THINKING: Array<{ value: ModelRef["thinking"]; label: string }> = [
  { value: undefined, label: "Default" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
]

const TRIGGER_KINDS = ["file", "schedule", "comment", "message"] as const

/** The kinds above, for membership: a plugin's own kind is offered only when it is in use (§3). */
const KNOWN_KINDS = new Set<string>(TRIGGER_KINDS)

/** Where each trigger kind keeps its one setting (§3). */
const TRIGGER_PARAM: Record<string, string> = {
  file: "pattern",
  schedule: "every",
  comment: "surface",
  message: "pattern",
}

/** A line that stays one line, cut with an ellipsis. */
const LINE = {
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
} as const

const AREA = { ...FIELD, minHeight: 62 } as const

/** One line of text where a newline would break the field's shape. */
function singleLine(text: string): string {
  return text.replace(/[\r\n]+/g, " ")
}

/** A trigger read as data, so an unknown plugin kind still round-trips untouched. */
function triggerData(trigger: Trigger): Record<string, unknown> & { kind: string } {
  return trigger as unknown as Record<string, unknown> & { kind: string }
}

/** A fresh trigger of one kind: the setting it keeps starts empty (§3). */
function retrigger(kind: string): Trigger {
  switch (kind) {
    case "file":
      return { kind: "file", pattern: "" }
    case "schedule":
      return { kind: "schedule", every: "" }
    case "comment":
      return { kind: "comment" }
    case "message":
      return { kind: "message", pattern: "" }
    default:
      return { kind, config: {} }
  }
}

function newRoutineId(): string {
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

/** A section of the sheet: the app's card, named by its kicker (§3, §11). */
function Section({ kicker, children }: { kicker: string; children: ReactNode }) {
  return (
    <Card pad={13}>
      <Text {...KICKER}>{kicker}</Text>
      <View marginTop={11} gap={11}>
        {children}
      </View>
    </Card>
  )
}

/** The pattern that means "any file a channel watches". */
const ANY_FILE = "**/*"

/** The file types a duck is narrowed to, read back from its patterns; none means every type. */
export function fileTypesOf(caresAbout: readonly string[]): string[] {
  return caresAbout.flatMap((pattern) => {
    const type = /^\*\*\/\*\.([A-Za-z0-9]+)$/.exec(pattern)?.[1]
    return type === undefined ? [] : [type]
  })
}

/** The patterns for a list of file types as a person types it: `go, md` or `.go .md`; empty means any file. */
export function patternsOf(types: string): string[] {
  const named = types
    .split(/[\s,]+/)
    .map((type) => type.replace(/^\*?\./, "").trim())
    .filter((type) => /^[A-Za-z0-9]+$/.test(type))
  return named.length === 0 ? [ANY_FILE] : [...new Set(named)].map((type) => `**/*.${type}`)
}

/** One on/off setting of the duck: a box, its name, and a line that says what it changes. */
function Check({
  label,
  note,
  on,
  disabled,
  onToggle,
}: {
  label: string
  note: string
  on: boolean
  disabled: boolean
  onToggle: () => void
}) {
  return (
    <View
      {...switchable(() => {
        if (!disabled) onToggle()
      }, label, on)}
      aria-disabled={disabled}
      flexDirection="row"
      alignItems="flex-start"
      gap={9}
    >
      <View
        width={13}
        height={13}
        marginTop={1}
        alignItems="center"
        justifyContent="center"
        borderRadius={4}
        borderWidth={1}
        borderColor={on ? palette.accent : palette.line2}
        backgroundColor={on ? palette.accent : palette.card}
      >
        {on ? (
          <Text fontFamily="mono" fontSize={8.5} lineHeight="8.5px" fontWeight="600" color={palette.sendOn}>
            ✓
          </Text>
        ) : null}
      </View>
      <View flex={1} minWidth={0}>
        <Text fontFamily="sans" fontSize={12} lineHeight="17px" fontWeight="600" color={palette.slate}>
          {label}
        </Text>
        <Text {...NOTE}>{note}</Text>
      </View>
    </View>
  )
}

function Chip({
  label,
  name,
  selected,
  disabled,
  dot,
  mark,
  onPress,
}: {
  label: string
  /** The accessible name, when the visible label alone is ambiguous in a list. */
  name?: string
  selected: boolean
  disabled: boolean
  dot?: string
  /** The provider whose initial the chip carries, when it names one. */
  mark?: string
  onPress: () => void
}) {
  return (
    <View
      {...pressable(
        () => {
          if (!disabled) onPress()
        },
        name ?? label,
        selected,
      )}
      aria-disabled={disabled}
      opacity={disabled ? 0.55 : 1}
      flexDirection="row"
      alignItems="center"
      gap={5}
      paddingVertical={5}
      paddingHorizontal={8}
      borderWidth={1}
      borderColor={selected ? palette.accentLine : palette.line2}
      backgroundColor={selected ? palette.accentSoft : palette.card}
      borderRadius={20}
    >
      {mark === undefined ? null : <ProviderMark name={mark} size={14} />}
      {dot === undefined ? null : (
        <View width={7} height={7} borderRadius={4} backgroundColor={dot} aria-hidden />
      )}
      <Text {...CHIP} color={selected ? palette.accentDark : palette.muted}>
        {label}
      </Text>
    </View>
  )
}

function Button({
  label,
  name,
  primary,
  disabled,
  onPress,
}: {
  label: string
  /** The accessible name, when the visible label alone is ambiguous in a list. */
  name?: string
  primary?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  return (
    <View
      {...pressable(
        () => {
          if (!disabled) onPress()
        },
        name ?? label,
      )}
      aria-disabled={disabled}
      opacity={disabled ? 0.5 : 1}
      paddingVertical={7}
      paddingHorizontal={11}
      borderRadius={7}
      borderWidth={1}
      borderColor={primary ? palette.accent : palette.line2}
      backgroundColor={primary ? palette.accent : palette.card}
    >
      <Text {...CHIP} textTransform="capitalize" color={primary ? palette.sendOn : palette.muted}>
        {label}
      </Text>
    </View>
  )
}

/**
 * A number typed into a text field: the buffer is local so a half-typed value
 * survives, and the draft only ever sees a number inside its bounds.
 */
function NumberField({
  label,
  hint,
  value,
  min,
  whole,
  disabled,
  onChange,
}: {
  label: string
  hint?: string
  value: number
  min: number
  whole: boolean
  disabled: boolean
  onChange: (next: number) => void
}) {
  const [text, setText] = useState(String(value))

  useEffect(() => {
    setText((current) => (Number(current.trim()) === value ? current : String(value)))
  }, [value])

  return (
    <Field label={label} hint={hint}>
      <TextArea
        aria-label={label}
        value={text}
        onChangeText={(next: string) => {
          setText(next)
          const parsed = Number(next.trim())
          if (next.trim().length === 0 || !Number.isFinite(parsed) || parsed < min) return
          onChange(whole ? Math.trunc(parsed) : parsed)
        }}
        onBlur={() => {
          const parsed = Number(text.trim())
          if (text.trim().length === 0 || !Number.isFinite(parsed) || parsed < min) setText(String(value))
        }}
        disabled={disabled}
        rows={1}
        {...FIELD}
      />
    </Field>
  )
}

function TriggerParam({
  trigger,
  disabled,
  onChange,
}: {
  trigger: Trigger
  disabled: boolean
  onChange: (next: Trigger) => void
}) {
  const data = triggerData(trigger)
  const key = TRIGGER_PARAM[data.kind]
  if (key === undefined) {
    return (
      <Text {...NOTE}>
        {`the `}
        {data.kind}
        {` trigger takes its settings from the plugin that registered it`}
      </Text>
    )
  }
  const stored = data[key]
  const value = typeof stored === "string" ? stored : ""
  return (
    <TextArea
      aria-label={`${data.kind} trigger ${key}`}
      value={value}
      onChangeText={(next: string) => {
        const typed = singleLine(next)
        const written: Record<string, unknown> = { ...data, [key]: typed }
        if (key === "surface" && typed.length === 0) delete written[key]
        onChange(written as unknown as Trigger)
      }}
      disabled={disabled}
      placeholder={
        data.kind === "message" ? "a message pattern, or any message"
          : key === "pattern" ? "src/**/*.ts" : key === "every" ? "every 15m, or a cron line" : "a surface id, or any of them"
      }
      rows={1}
      {...FIELD}
    />
  )
}

function RoutineCard({
  routine,
  triggerKinds,
  disabled,
  onChange,
  onRemove,
}: {
  routine: Routine
  triggerKinds: readonly string[]
  disabled: boolean
  onChange: (next: Routine) => void
  onRemove: () => void
}) {
  const kind = routine.on.kind
  const kinds = KNOWN_KINDS.has(kind) ? triggerKinds : [...triggerKinds, kind]

  return (
    <View
      borderWidth={1}
      borderColor={palette.line}
      borderRadius={9}
      backgroundColor={palette.paper}
      paddingVertical={10}
      paddingHorizontal={10}
      gap={9}
    >
      <View flexDirection="row" alignItems="center" gap={8}>
        <View flex={1} minWidth={0}>
          <Text {...LABEL}>routine name</Text>
          <TextArea
            aria-label="routine name"
            value={routine.name}
            onChangeText={(next: string) => onChange({ ...routine, name: singleLine(next) })}
            disabled={disabled}
            rows={1}
            {...FIELD}
          />
        </View>
        <View marginTop={12}>
          <Button label="remove" name={`remove routine ${routine.name || routine.id}`} disabled={disabled} onPress={onRemove} />
        </View>
      </View>

      <Field label="instruction">
        <TextArea
          aria-label={`instruction for ${routine.name || routine.id}`}
          value={routine.instruction}
          onChangeText={(next: string) => onChange({ ...routine, instruction: next })}
          disabled={disabled}
          placeholder="what this duck does when the trigger fires"
          rows={2}
          {...AREA}
        />
      </Field>

      <View>
        <Text {...LABEL}>wakes on</Text>
        <View marginTop={6} flexDirection="row" flexWrap="wrap" gap={5}>
          {kinds.map((option) => (
            <Chip
              key={option}
              label={option}
              name={`wake on ${option}`}
              selected={option === kind}
              disabled={disabled}
              onPress={() => onChange({ ...routine, on: retrigger(option) })}
            />
          ))}
        </View>
        <View marginTop={7}>
          {kinds.includes(kind) ? (
            <TriggerParam
              trigger={routine.on}
              disabled={disabled}
              onChange={(next) => onChange({ ...routine, on: next })}
            />
          ) : (
            <Text {...NOTE}>File changes can only wake a local duck. Choose another trigger or remove this routine.</Text>
          )}
        </View>
      </View>
    </View>
  )
}

/** Who wrote a memory and when, as the list says it under each one. */
function memoryNote(entry: MemoryEntry): string {
  const when = new Date(entry.at).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
  return `${entry.source === "manual" ? "Added manually" : "Learned automatically"} · ${when}`
}

/**
 * What the duck remembers, in place of its definition: the list, a way to drop one, and a
 * way to add one by hand. Every change leaves through `onChange` as the whole list.
 */
function MemoriesView({
  duckName,
  tint,
  memories,
  page,
  onChange,
  onBack,
}: {
  duckName: string
  /** The duck's own colour, for the one word the pitch underlines. */
  tint: string
  memories: readonly MemoryEntry[]
  page: boolean
  onChange: (entries: MemoryEntry[]) => void
  onBack: () => void
}) {
  /** The memory being typed; `undefined` while the add button shows instead. */
  const [adding, setAdding] = useState<string | undefined>(undefined)
  const text = adding?.trim() ?? ""

  const add = (): void => {
    if (text.length === 0) return
    onChange([...memories, { id: crypto.randomUUID(), text, at: Date.now(), source: "manual" }])
    setAdding(undefined)
  }

  return (
    <>
      <View
        flexDirection="row"
        alignItems="center"
        paddingVertical={13}
        paddingHorizontal={page ? 30 : 15}
        backgroundColor={palette.paper2}
        borderBottomWidth={1}
        borderBottomColor={palette.line}
      >
        <View
          {...pressable(onBack, "back to the duck")}
          width={22}
          height={22}
          alignItems="center"
          justifyContent="center"
          borderRadius={11}
          borderWidth={1}
          borderColor={palette.line2}
          backgroundColor={palette.card}
        >
          <Text fontFamily="mono" fontSize={13} lineHeight="13px" color={palette.muted}>
            ‹
          </Text>
        </View>
        <Text
          flex={1}
          textAlign="center"
          fontFamily="sans"
          fontSize={14}
          lineHeight="18px"
          fontWeight="700"
          color={palette.ink}
        >
          Memories
        </Text>
        <View width={22} />
      </View>

      <View
        flex={1}
        overflow="auto"
        paddingTop={page ? 22 : 15}
        paddingHorizontal={page ? 30 : 15}
        paddingBottom={40}
      >
        <View width="100%" maxWidth={560} alignSelf="center">
          {memories.map((entry) => (
            <View
              key={entry.id}
              flexDirection="row"
              alignItems="center"
              gap={12}
              paddingVertical={11}
              borderBottomWidth={1}
              borderBottomColor={palette.line}
            >
              <View flex={1} minWidth={0}>
                <Markdown text={entry.text} />
                <Text marginTop={3} {...NOTE}>
                  {memoryNote(entry)}
                </Text>
              </View>
              <View
                {...pressable(
                  () => onChange(memories.filter((kept) => kept.id !== entry.id)),
                  `delete the memory "${entry.text}"`,
                )}
                width={26}
                height={26}
                flexShrink={0}
                alignItems="center"
                justifyContent="center"
                borderRadius={7}
              >
                <svg
                  viewBox="0 0 16 16"
                  width={14}
                  height={14}
                  fill="none"
                  stroke={palette.faint}
                  strokeWidth={1.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <path d="M2.5 4.5h11M6.5 4.5V3h3v1.5M4 4.5l.6 8.5h6.8l.6-8.5M6.7 7v3.8M9.3 7v3.8" />
                </svg>
              </View>
            </View>
          ))}

          <View alignItems="center" paddingTop={memories.length === 0 ? 56 : 44}>
            <Text
              fontFamily="sans"
              fontSize={22}
              lineHeight="27px"
              fontWeight="700"
              letterSpacing={-0.33}
              color={palette.muted}
            >
              Tell it once.
            </Text>
            <Text
              fontFamily="sans"
              fontSize={22}
              lineHeight="27px"
              fontWeight="700"
              letterSpacing={-0.33}
              color={palette.ink}
            >
              It will <Text color={tint}>remember</Text>.
            </Text>
            <Text
              marginTop={12}
              maxWidth={300}
              textAlign="center"
              fontFamily="sans"
              fontSize={13}
              lineHeight="19px"
              color={palette.muted}
            >
              {`${duckName.trim() || "This duck"} saves what it learns in your chats. You can also add a memory yourself.`}
            </Text>

            {adding === undefined ? (
              <View marginTop={16}>
                <Button label="+ add memory" onPress={() => setAdding("")} />
              </View>
            ) : (
              <View marginTop={16} width="100%" gap={8}>
                <PromptEditor
                  label="new memory"
                  value={adding}
                  onChange={setAdding}
                  placeholder="One fact the duck should keep"
                  minHeight={72}
                  autoFocus
                />
                <View flexDirection="row" gap={8}>
                  <Button label="save" primary disabled={text.length === 0} onPress={add} />
                  <Button
                    label="cancel"
                    name="cancel the new memory"
                    onPress={() => setAdding(undefined)}
                  />
                </View>
              </View>
            )}
          </View>
        </View>
      </View>
    </>
  )
}

/** One section of the sheet: its name, and the fields under it. A dialog shows one at a time. */
type SheetSection = { id: string; body: ReactNode }

/**
 * The dialog's list of the sheet's own sections, in the sheet's order, with the open one lit:
 * a column beside the section, and on a phone a row above it that scrolls sideways.
 */
function SheetNav({
  sections,
  active,
  onSelect,
}: {
  sections: readonly SheetSection[]
  active: string
  onSelect: (id: string) => void
}) {
  return (
    <View
      width={{ default: 196, phone: "100%" }}
      flexDirection={{ default: "column", phone: "row" }}
      flexShrink={0}
      overflow="auto"
      gap={2}
      paddingVertical={{ default: 13, phone: 8 }}
      paddingHorizontal={10}
      backgroundColor={palette.paper2}
      borderRightWidth={{ default: 1, phone: 0 }}
      borderRightColor={palette.line}
      borderBottomWidth={{ default: 0, phone: 1 }}
      borderBottomColor={palette.line}
      role="navigation"
      aria-label="sheet sections"
    >
      {sections.map((section) => {
        const on = section.id === active
        return (
          <View
            key={section.id}
            flexShrink={0}
            paddingVertical={8}
            paddingHorizontal={10}
            borderRadius={7}
            backgroundColor={{ default: on ? palette.line : palette.paper2, hover: palette.card }}
            {...pressable(() => onSelect(section.id), section.id, on)}
          >
            <Text {...KICKER} color={on ? palette.ink : palette.muted}>
              {section.id}
            </Text>
          </View>
        )
      })}
    </View>
  )
}

/**
 * The duck sheet: a duck's whole definition — who it is, what runs it, what it
 * is allowed to do, when it wakes, and what it may spend. It holds no state but
 * which capability config is open and which of its sections the dialog shows,
 * and every edit leaves through `onChange`.
 */
export function DuckSheet(props: DuckSheetProps) {
  const { draft, capabilities, skills, providers, capabilityDefaults, busy: saving, onMessage, onCancel, layout = "sheet" } = props
  /** The memories take the sheet's place while they are open, and hand it back. */
  const [view, setView] = useState<"definition" | "memories">("definition")
  /** The file types as typed, so a half-written list is not rewritten under the cursor. */
  const [typesText, setTypesText] = useState<string | undefined>(undefined)
  /** The section a dialog shows: the one picked in its list, or the first until one is. */
  const [shownId, setShownId] = useState<string | undefined>(undefined)
  /** Whether the model picker under the Model row is open. */
  const [picking, setPicking] = useState(false)

  const builtIn = "onCustomize" in props
  const editing = props.readOnly ? undefined : props
  const saved = "memories" in props && draft.id.length > 0 ? props : undefined
  const onChange = (patch: Partial<DuckDraft>): void => {
    editing?.onChange(patch)
  }

  const tint = TINTS.find((value) => value === draft.color) ?? "duck"
  const colors = TINT_COLORS[tint]
  const wordCount = draft.instructions.split(/\s+/).filter(Boolean).length
  const local = props.storageMode !== "production"
  const triggerKinds = TRIGGER_KINDS.filter((kind) => isTriggerAvailable(kind, props.storageMode))
  const fileTriggers = triggerKinds.includes("file")
  const unavailable = draft.routines.some(({ on }) => !isTriggerAvailable(on.kind, props.storageMode))
  const canSave = !saving && !unavailable && draft.name.trim().length > 0
  const busy = saving || !editing
  /** What runs the duck, as the header says it: a code duck's driver, or the engine for a model duck (§3). */
  const runsOn = draft.driver ?? MODEL_DRIVER_ID
  const memories = saved?.memories ?? []

  const knownSkills = new Set<string>(skills)
  const extraSkills = draft.skills.filter((skill) => !knownSkills.has(skill))

  /** The provider the duck's model names, and the model's own name: the row shows what it is. */
  const picked = providers.find((provider) => provider.id === draft.model?.provider)
  const pickedName = picked?.models.find((model) => model.id === draft.model?.model)?.name
  /** The thinking level is shown when one is set; an unset one is drawn by its chip in the picker only. */
  const thinkingLabel =
    draft.model?.thinking === undefined
      ? undefined
      : THINKING.find((option) => option.value === draft.model?.thinking)?.label
  const pickedLine = [pickedName ?? draft.model?.model ?? "app default", thinkingLabel]
    .filter((part) => part !== undefined)
    .join(" · ")

  const page = layout === "page"
  const dialog = layout === "dialog"

  const toggleInList = (list: string[], id: string, on: boolean): string[] =>
    on ? [...list.filter((entry) => entry !== id), id] : list.filter((entry) => entry !== id)

  /**
   * The sheet's sections, once: every presentation renders these same cards, and the dialog's
   * list is built from them, so a section is added here and nowhere else.
   */
  const sections: SheetSection[] = [
    {
      id: "identity",
      body: (
        <>
          <Field label="name">
            <TextArea
              aria-label="duck name"
              value={draft.name}
              onChangeText={(next: string) => onChange({ name: singleLine(next) })}
              disabled={busy}
              placeholder="Backend Duck"
              rows={1}
              {...FIELD}
            />
          </Field>
          <Field label="title" hint="the one line the roster and the message header show">
            <TextArea
              aria-label="duck title"
              value={draft.title}
              onChangeText={(next: string) => onChange({ title: singleLine(next) })}
              disabled={busy}
              placeholder="reads the migration you just wrote"
              rows={1}
              {...FIELD}
            />
          </Field>
          <Field label="description">
            <TextArea
              aria-label="duck description"
              value={draft.description}
              onChangeText={(next: string) => onChange({ description: next })}
              disabled={busy}
              placeholder="what this duck is for, in plain speech"
              rows={2}
              {...AREA}
            />
          </Field>
          <View>
            <Text {...LABEL}>color</Text>
            <View marginTop={6} flexDirection="row" flexWrap="wrap" gap={6} role="group" aria-label="duck color">
              {TINTS.map((option) => (
                <View
                  key={option}
                  {...pressable(
                    () => {
                      if (!busy) onChange({ color: option })
                    },
                    `color ${option}`,
                    option === tint,
                  )}
                  aria-disabled={busy}
                  width={22}
                  height={22}
                  borderRadius={11}
                  backgroundColor={TINT_COLORS[option].color}
                  borderWidth={option === tint ? 2 : 1}
                  borderColor={option === tint ? palette.ink : palette.line2}
                />
              ))}
            </View>
          </View>
        </>
      ),
    },
    {
      id: "instruction",
      body: (
        <>
          <Field label="what it does" hint="the duck's prompt, in markdown: who it is, what it does when it wakes, what it never does">
            <PromptEditor
              label="duck instructions"
              value={draft.instructions}
              onChange={(next) => onChange({ instructions: next })}
              disabled={busy}
              placeholder={"You help the person see what their loop does.\n\n- Show it with a block, then ask one question.\n- Never write the corrected code."}
              roomy={page}
            />
          </Field>
          <Field label="reply style" hint="how it talks when it answers">
            <TextArea
              aria-label="duck reply style"
              value={draft.replyStyle}
              onChangeText={(next: string) => onChange({ replyStyle: next })}
              disabled={busy}
              placeholder="short paragraphs, no preamble"
              rows={2}
              {...AREA}
            />
          </Field>
          <Check
            label="blind"
            note="it sees the change and its own conversation, but not the rest of the channel"
            on={draft.blind}
            disabled={busy}
            onToggle={() => onChange({ blind: !draft.blind })}
          />
        </>
      ),
    },
    ...(saved !== undefined
      ? [
          {
            id: "memories",
            body: (
              <View
                {...pressable(() => setView("memories"), "open the memories")}
                flexDirection="row"
                alignItems="center"
                gap={8}
              >
                <Text flex={1} fontFamily="sans" fontSize={13} lineHeight="18px" fontWeight="600" color={palette.ink}>
                  Memories
                </Text>
                <Text {...NOTE} color={palette.muted}>{`${memories.length} saved`}</Text>
                <Text fontFamily="mono" fontSize={13} lineHeight="13px" color={palette.faint}>
                  ›
                </Text>
              </View>
            ),
          },
        ]
      : []),
    {
      id: "brain",
      body: (
        <>
          {draft.driver === undefined ? (
            <>
              <View
                {...pressable(
                  () => {
                    if (!busy) setPicking((open) => !open)
                  },
                  "choose the model",
                  picking,
                )}
                flexDirection="row"
                alignItems="center"
                gap={10}
                paddingVertical={7}
                paddingHorizontal={8}
                borderRadius={7}
                backgroundColor={picking ? palette.paper2 : "transparent"}
                aria-expanded={picking}
              >
                <ProviderMark name={picked?.name ?? "duck"} size={20} />
                <Text {...LABEL} width={54}>
                  model
                </Text>
                <Text {...NAME} flex={1} minWidth={0} {...LINE}>
                  {pickedLine}
                </Text>
                {busy ? null : <Text {...META}>{picking ? "close" : "change"}</Text>}
              </View>

              {picking ? (
                <Card list="model picker">
                  <View flexDirection="row" alignItems="center" gap={8} paddingVertical={9} paddingHorizontal={12}>
                    <Text {...LABEL} flex={1}>
                      model
                    </Text>
                    <Text {...META} {...LINE} flexShrink={1}>
                      {pickedLine}
                    </Text>
                  </View>

                  <View borderTopWidth={1} borderTopColor={palette.line} paddingVertical={10} paddingHorizontal={12}>
                    <Text {...LABEL}>provider</Text>
                    <View marginTop={7} flexDirection="row" flexWrap="wrap" gap={5}>
                      <Chip
                        label="app default"
                        selected={draft.model === undefined}
                        disabled={busy}
                        onPress={() => onChange({ model: undefined })}
                      />
                      {providers.map((provider) => (
                        <Chip
                          key={provider.id}
                          label={provider.name}
                          name={`provider ${provider.name}`}
                          mark={provider.name}
                          selected={draft.model?.provider === provider.id}
                          disabled={busy}
                          onPress={() =>
                            onChange({
                              model: {
                                provider: provider.id,
                                model:
                                  draft.model?.provider === provider.id
                                    ? draft.model.model
                                    : (provider.models[0]?.id ?? ""),
                                thinking: draft.model?.thinking,
                              },
                            })
                          }
                        />
                      ))}
                    </View>
                    {providers.length === 0 ? (
                      <Text {...NOTE} marginTop={6}>
                        no provider is configured yet
                      </Text>
                    ) : null}
                  </View>

                  {draft.model === undefined ? null : (
                    <>
                      <View borderTopWidth={1} borderTopColor={palette.line} paddingVertical={10} paddingHorizontal={12}>
                        <Text {...LABEL}>model</Text>
                        <View marginTop={7}>
                          {(picked?.models ?? []).length === 0 ? (
                            <Text {...NOTE}>this provider lists no models</Text>
                          ) : (
                            (picked?.models ?? []).map((model) => {
                              const on = draft.model?.model === model.id
                              return (
                                <View
                                  key={model.id}
                                  {...pressable(
                                    () => {
                                      if (busy) return
                                      onChange({
                                        model: {
                                          provider: draft.model?.provider ?? "",
                                          model: model.id,
                                          thinking: draft.model?.thinking,
                                        },
                                      })
                                    },
                                    `model ${model.name}`,
                                    on,
                                  )}
                                  aria-disabled={busy}
                                  flexDirection="row"
                                  alignItems="center"
                                  gap={9}
                                  borderRadius={6}
                                  paddingVertical={6}
                                  paddingHorizontal={6}
                                  backgroundColor={on ? palette.accentSoft : "transparent"}
                                >
                                  <Text
                                    flex={1}
                                    minWidth={0}
                                    fontSize={12.5}
                                    lineHeight="16px"
                                    fontWeight={on ? "600" : "500"}
                                    color={on ? palette.accentDark : palette.ink}
                                    {...LINE}
                                  >
                                    {model.name}
                                  </Text>
                                  <Text fontFamily="sans" fontSize={12} lineHeight="17px" color={palette.faint}>
                                    {model.id}
                                  </Text>
                                </View>
                              )
                            })
                          )}
                        </View>
                      </View>

                      <View borderTopWidth={1} borderTopColor={palette.line} paddingVertical={10} paddingHorizontal={12}>
                        <Text {...LABEL}>thinking</Text>
                        <View marginTop={7} flexDirection="row" flexWrap="wrap" gap={5}>
                          {THINKING.map((option) => (
                            <Chip
                              key={option.label}
                              label={option.label}
                              name={`thinking ${option.label}`}
                              selected={draft.model?.thinking === option.value}
                              disabled={busy}
                              onPress={() =>
                                onChange({
                                  model: {
                                    provider: draft.model?.provider ?? "",
                                    model: draft.model?.model ?? "",
                                    thinking: option.value,
                                  },
                                })
                              }
                            />
                          ))}
                        </View>
                      </View>
                    </>
                  )}
                </Card>
              ) : null}
            </>
          ) : (
            <Text {...NOTE}>
              {`this duck returns parts from code; its model and thinking settings are unused`}
            </Text>
          )}
        </>
      ),
    },
    ...(local
      ? [
          {
            id: "skills",
            body: (
              <>
                {skills.length === 0 && draft.skills.length === 0 ? (
                  <Text {...NOTE}>no skill is installed yet</Text>
                ) : (
                  <View flexDirection="row" flexWrap="wrap" gap={5} role="group" aria-label="duck skills">
                    {[...skills, ...extraSkills].map((skill) => {
                      const on = draft.skills.includes(skill)
                      return (
                        <Chip
                          key={skill}
                          label={skill}
                          name={`skill ${skill}`}
                          selected={on}
                          disabled={busy}
                          onPress={() => onChange({ skills: toggleInList(draft.skills, skill, !on) })}
                        />
                      )
                    })}
                  </View>
                )}
                <Text {...NOTE}>a skill adds its own instructions; it grants no tool by itself</Text>
              </>
            ),
          },
        ]
      : []),
    {
      id: "capabilities",
      body: (
        <CapabilitySettings
          scope="grant"
          duckId={draft.id}
          capabilities={capabilities}
          grants={draft.capabilities}
          legacy={draft.legacyTabs}
          defaults={capabilityDefaults}
          disabled={busy}
          onChange={(capabilities, legacyTabs) => onChange({ capabilities, legacyTabs })}
        />
      ),
    },
    {
      id: "when it wakes",
      body: (
        <>
          <Check
            label="wakes on other ducks' messages"
            note="when another duck that allows it posts in the channel, this duck answers too. Off, it answers only you"
            on={draft.wakesOnDucks === true}
            disabled={busy}
            onToggle={() => onChange({ wakesOnDucks: draft.wakesOnDucks !== true })}
          />
          <Check
            label="its messages may wake other ducks"
            note="the ducks that wake on other ducks' messages answer what this duck posts"
            on={draft.wakesDucks === true}
            disabled={busy}
            onToggle={() => onChange({ wakesDucks: draft.wakesDucks !== true })}
          />
          {fileTriggers && draft.wakesOnDucks === true ? (
            <Field label="only these file types" hint="for saved files: extensions, separated by spaces or commas — leave empty for every type">
              <TextArea
                aria-label="file types this duck reacts to"
                value={typesText ?? fileTypesOf(draft.caresAbout).join(", ")}
                onChangeText={(next: string) => {
                  setTypesText(next)
                  onChange({ caresAbout: patternsOf(next) })
                }}
                disabled={busy}
                placeholder="go, md"
                rows={1}
                {...FIELD}
              />
            </Field>
          ) : null}

          <View>
            <Text {...LABEL}>routines</Text>
            <View marginTop={6} gap={8}>
              {draft.routines.map((routine) => (
                <RoutineCard
                  key={routine.id}
                  routine={routine}
                  triggerKinds={triggerKinds}
                  disabled={busy}
                  onChange={(next) =>
                    onChange({
                      routines: draft.routines.map((entry) => (entry.id === routine.id ? next : entry)),
                    })
                  }
                  onRemove={() =>
                    onChange({ routines: draft.routines.filter((entry) => entry.id !== routine.id) })
                  }
                />
              ))}
              {draft.routines.length === 0 ? <Text {...NOTE}>no routine yet — it still answers when addressed</Text> : null}
            </View>
            <View marginTop={8}>
              <Button
                label="add routine"
                disabled={busy}
                onPress={() =>
                  onChange({
                    routines: [
                      ...draft.routines,
                      { id: newRoutineId(), name: "", instruction: "", on: retrigger(fileTriggers ? "file" : "message") },
                    ],
                  })
                }
              />
            </View>
          </View>
        </>
      ),
    },
    {
      id: "limits",
      body: (
        <>
          <NumberField
            label="max turns"
            hint="how many steps one turn may take"
            value={draft.limits.maxTurns}
            min={1}
            whole
            disabled={busy}
            onChange={(next) => onChange({ limits: { ...draft.limits, maxTurns: next } })}
          />
          <NumberField
            label="duck call depth"
            hint="how deep a duck may call another duck"
            value={draft.limits.duckCallDepth}
            min={0}
            whole
            disabled={busy}
            onChange={(next) => onChange({ limits: { ...draft.limits, duckCallDepth: next } })}
          />
          <NumberField
            label="turn timeout"
            hint="milliseconds a turn may run before it is interrupted"
            value={draft.limits.turnTimeoutMs}
            min={1}
            whole
            disabled={busy}
            onChange={(next) => onChange({ limits: { ...draft.limits, turnTimeoutMs: next } })}
          />
          <NumberField
            label="budget"
            hint="dollars this duck may spend before it parks"
            value={draft.limits.budgetUsd}
            min={0}
            whole={false}
            disabled={busy}
            onChange={(next) => onChange({ limits: { ...draft.limits, budgetUsd: next } })}
          />
          <NumberField
            label="compaction reserve"
            hint="tokens kept free for the reply"
            value={draft.limits.compaction.reserveTokens}
            min={0}
            whole
            disabled={busy}
            onChange={(next) =>
              onChange({ limits: { ...draft.limits, compaction: { ...draft.limits.compaction, reserveTokens: next } } })
            }
          />
          <NumberField
            label="compaction keeps"
            hint="recent tokens a compaction never drops"
            value={draft.limits.compaction.keepRecentTokens}
            min={0}
            whole
            disabled={busy}
            onChange={(next) =>
              onChange({
                limits: { ...draft.limits, compaction: { ...draft.limits.compaction, keepRecentTokens: next } },
              })
            }
          />
          <Text {...NOTE}>a limit bounds a loop; it grants nothing</Text>
        </>
      ),
    },
    // Only editable definitions can be rolled back.
    ...(editing === undefined
      ? []
      : [
          {
            id: "versions",
            body: (
              <>
                {editing.versions.length === 0 ? (
                  <Text {...NOTE}>no version saved yet — every save writes one</Text>
                ) : (
                  <View flexDirection="row" flexWrap="wrap" gap={5} role="group" aria-label="saved versions">
                    {editing.versions.map((version) => (
                      <Chip
                        key={version}
                        label={`v${version}`}
                        name={`restore version ${version}`}
                        selected={false}
                        disabled={busy}
                        onPress={() => editing.onRollback(version)}
                      />
                    ))}
                  </View>
                )}
                <Text {...NOTE}>a rollback saves the older text as a new version; nothing is lost</Text>
                {local && saved ? (
                  <View>
                    <Button label="export duck" disabled={busy} onPress={editing.onExport} />
                  </View>
                ) : null}
              </>
            ),
          },
        ]),
  ]

  /** The section the dialog shows: the one picked by name, or the first. */
  const shown = sections.find((section) => section.id === shownId) ?? sections[0]

  return (
    <>
      {dialog ? (
        <View
          position="fixed"
          top={0}
          left={0}
          right={0}
          bottom={0}
          zIndex={41}
          backgroundColor={palette.railBg}
          opacity={0.72}
          aria-hidden
        />
      ) : null}
      <View
        {...(page
          ? { flex: 1, minHeight: 0 }
          : dialog
            ? {
                position: "fixed",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                margin: "auto",
                width: 1040,
                height: { default: 760, phone: "100dvh" },
                // A margin around it while there is room for one; a phone gives it the whole screen.
                maxWidth: { default: "calc(100vw - 48px)", phone: "100vw" },
                maxHeight: { default: "calc(100vh - 48px)", phone: "100dvh" },
                zIndex: 42,
                borderWidth: { default: 1, phone: 0 },
                borderColor: palette.line,
                borderRadius: { default: 12, phone: 0 },
                overflow: "hidden",
                boxShadow: "0 24px 64px -24px rgba(0,0,0,0.6)",
              }
            : {
                position: "fixed",
                top: 0,
                right: 0,
                bottom: 0,
                width: 460,
                maxWidth: "100vw",
                zIndex: 42,
                borderLeftWidth: 1,
                borderLeftColor: palette.line2,
                boxShadow: "-42px 0 72px -52px rgba(0,0,0,0.6)",
              })}
        flexDirection="column"
        backgroundColor={palette.paper}
        role={dialog ? "dialog" : "region"}
        aria-label={`duck sheet for ${draft.name || "a new duck"}`}
      >
        {saved !== undefined && view === "memories" ? (
          <MemoriesView
            duckName={draft.name}
            tint={colors.color}
            memories={memories}
            page={page}
            onChange={saved.onMemories}
            onBack={() => setView("definition")}
          />
        ) : (
          <>
        <View
          paddingTop={page ? 20 : 13}
          paddingHorizontal={page ? 30 : 15}
          paddingBottom={page ? 16 : 13}
          backgroundColor={palette.paper2}
          borderBottomWidth={1}
          borderBottomColor={palette.line}
        >
          <View flexDirection="row" alignItems="center" gap={8}>
            <Text flex={1} {...KICKER}>
              {builtIn
                ? `built-in duck · ${runsOn}`
                : props.readOnly ? runsOn
                : `${draft.origin === "installed" ? "installed duck" : "your duck"} · ${runsOn}`}
            </Text>
            <CloseButton
              label={page ? "close the duck and go back to the library" : "close the duck sheet"}
              onPress={onCancel}
              disabled={saving}
            />
          </View>

          <View flexDirection="row" alignItems="flex-start" gap={12} marginTop={9}>
            <Avatar size="profile" tint={tint} name={draft.name || "duck"} />
            <View flex={1} minWidth={0}>
              <Text
                fontFamily="sans"
                fontSize={22}
                lineHeight="25.3px"
                fontWeight="700"
                letterSpacing={-0.33}
                color={palette.ink}
              >
                {draft.name.trim().length === 0 ? "A duck with one job." : draft.name}
              </Text>
              <Text marginTop={4} {...NOTE}>
                {`${wordCount} ${wordCount === 1 ? "word" : "words"} of instruction · ${draft.capabilities.length} ${
                  draft.capabilities.length === 1 ? "capability" : "capabilities"
                }`}
              </Text>
            </View>
          </View>
        </View>

        {dialog ? (
          <View flexDirection={{ default: "row", phone: "column" }} flex={1} minHeight={0}>
            <SheetNav sections={sections} active={shown.id} onSelect={setShownId} />
            <View flex={1} minWidth={0} overflow="auto" padding={15} gap={13}>
              <Section key={shown.id} kicker={shown.id}>
                {shown.body}
              </Section>
            </View>
          </View>
        ) : (
          <View
            flex={1}
            overflow="auto"
            {...(page
              ? {
                  display: "grid",
                  // Two columns of sections, and one when there is no room for two.
                  gridTemplateColumns: { default: "minmax(0,1fr) minmax(0,1fr)", narrow: "minmax(0,1fr)" },
                  gridAutoRows: "min-content",
                  alignItems: "start",
                  gap: 13,
                  paddingTop: 22,
                  paddingHorizontal: pageGutter,
                  paddingBottom: 40,
                }
              : { paddingTop: 15, paddingHorizontal: 15, paddingBottom: 26, gap: 13 })}
          >
            {sections.map((section) => (
              <Section key={section.id} kicker={section.id}>
                {section.body}
              </Section>
            ))}
          </View>
        )}
          </>
        )}

        <View
          flexDirection="row"
          alignItems="center"
          gap={8}
          paddingVertical={11}
          paddingHorizontal={page ? 30 : 15}
          backgroundColor={palette.card}
          borderTopWidth={1}
          borderTopColor={palette.line}
        >
          {builtIn ? (
            <Button label="Customize a copy" primary disabled={saving} onPress={props.onCustomize} />
          ) : props.readOnly ? (
            <Button label="add" primary disabled={saving || unavailable} onPress={props.onAdd} />
          ) : (
            <Button label="save duck" primary disabled={!canSave} onPress={props.onSave} />
          )}
          {onMessage && <Button label="message" name={`message ${draft.name}`} disabled={saving} onPress={onMessage} />}
          <Button label={builtIn ? "close" : "cancel"} disabled={saving} onPress={onCancel} />
          <View flex={1} />
          {props.readOnly === true ? null : (
            <Text {...NOTE}>
              {saving ? "saving…" : unavailable ? "change or remove the unavailable trigger"
                : canSave ? "save writes a new version" : "a duck needs a name"}
            </Text>
          )}
        </View>
      </View>
    </>
  )
}
