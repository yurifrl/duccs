import type { Provider } from "@duck/contracts"
import { useState, type ReactNode } from "react"
import { Input, Text, TextArea, View } from "tamagui"

import { marks, palette } from "../theme"
import { pressable, switchable } from "./pressable"

/**
 * The parts a settings-shaped page is built from (§3, §11): the text styles, the section, the
 * labelled field, the verbs and the one filled control. One definition each, so the settings page
 * and the providers page it opens read the same way.
 */

export const KICKER = marks.kicker

export const LINE = {
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
} as const
export const LABEL = {
  fontFamily: "sans",
  fontSize: 12,
  lineHeight: "18px",
  fontWeight: "600",
  textTransform: "capitalize",
  color: palette.slate,
} as const

export const NOTE = {
  fontFamily: "sans",
  fontSize: 11,
  lineHeight: "15.5px",
  color: palette.faint,
} as const

export const NAME = {
  fontFamily: "sans",
  fontSize: 13,
  lineHeight: "17.5px",
  fontWeight: "600",
  color: palette.ink,
} as const

export const MONO = {
  fontFamily: "mono",
  fontSize: 11.5,
  lineHeight: "15.5px",
  fontWeight: "600",
  color: palette.ink,
} as const

export const META = NOTE
export const CHIP = {
  fontFamily: "sans",
  fontSize: 12,
  lineHeight: "16px",
  fontWeight: "600",
} as const

export const LINK = {
  ...CHIP,
  color: palette.muted,
} as const

export const EMPTY = {
  paddingVertical: 10,
  fontSize: 11.5,
  lineHeight: "16px",
  color: palette.faint,
} as const

export const FIELD = {
  minHeight: 35,
  paddingVertical: 7,
  paddingHorizontal: 9,
  backgroundColor: palette.paper2,
  borderWidth: 1,
  borderColor: palette.line2,
  borderRadius: 7,
  color: palette.ink,
  placeholderTextColor: palette.placeholder,
  fontFamily: "sans",
  fontSize: 13,
  lineHeight: "19px",
  outline: "none",
} as const

/** The name of a provider page, above the sections that describe it. */
export const TITLE = {
  fontSize: 15,
  lineHeight: "20px",
  fontWeight: "700",
  color: palette.ink,
} as const

/**
 * A section of the page: a section heading, an optional line of plain speech, a hairline above. A
 * section whose verb exists carries it on the right of its kicker ("Scan again", "Hide all"). A
 * section whose name is the provider's own schema's heading draws no kicker, only the hairline,
 * so its fields stand as rows of a card under nothing.
 */
export function Section({
  kicker,
  note,
  action,
  children,
}: {
  kicker?: string
  note?: string
  action?: ReactNode
  children: ReactNode
}) {
  const headed = kicker !== undefined || action !== undefined
  return (
    <View borderTopWidth={1} borderTopColor={palette.line} paddingTop={14} marginTop={20}>
      {headed ? (
        <View
          flexDirection="row"
          alignItems="center"
          gap={8}
          marginBottom={note === undefined ? 12 : 5}
        >
          <Text {...KICKER} flex={1}>
            {kicker ?? ""}
          </Text>
          {action}
        </View>
      ) : null}
      {note === undefined ? null : (
        <Text {...NOTE} marginBottom={12} maxWidth={560}>
          {note}
        </Text>
      )}
      {children}
    </View>
  )
}

/**
 * A labelled field: the visible name above the control, the schema's own words under it, and a red
 * star when the schema requires it. It keeps the height it needs, so a card of fields never
 * compresses one; `fill` is how a field inside a row takes the row's leftover width.
 */
export function Field({
  label,
  hint,
  required = false,
  fill = false,
  children,
}: {
  label: string
  hint?: string
  required?: boolean
  fill?: boolean
  children: ReactNode
}) {
  return (
    <View flexDirection="column" gap={6} flexShrink={0} minWidth={0} flex={fill ? 1 : undefined}>
      <Text {...LABEL}>
        {label}
        {required ? <Text color={palette.tra}> *</Text> : null}
      </Text>
      {children}
      {hint === undefined ? null : <Text {...NOTE}>{hint}</Text>}
    </View>
  )
}

/**
 * The card every block of these pages is drawn in (§3, §11): the same box a duck sheet's section
 * uses, so a provider's rows, its models and its fields read as one kind of furniture. A card of
 * rows is a list, and says so.
 */
export function Card({
  pad = 0,
  list,
  children,
}: {
  pad?: number
  list?: string
  children: ReactNode
}) {
  return (
    <View
      {...(list === undefined ? {} : { role: "list" as const, "aria-label": list })}
      paddingVertical={pad}
      paddingHorizontal={pad}
      backgroundColor={palette.card}
      borderWidth={1}
      borderColor={palette.line}
      borderRadius={10}
      overflow="hidden"
    >
      {children}
    </View>
  )
}

/**
 * One row of a card. The hairline between rows is the row's own top border, so the first row has
 * none; a row that opens something carries the pointer, Enter and Space contract of a button.
 */
export function CardRow({
  first = false,
  press,
  children,
}: {
  first?: boolean
  press?: { run: () => void; label: string }
  children: ReactNode
}) {
  const shell = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderTopWidth: first ? 0 : 1,
    borderTopColor: palette.line,
  }
  return (
    <View role="listitem">
      {press === undefined ? (
        <View {...shell}>{children}</View>
      ) : (
        <View
          {...shell}
          {...pressable(press.run, press.label)}
          backgroundColor={{ hover: palette.paper2 }}
        >
          {children}
        </View>
      )}
    </View>
  )
}

/** The marker a row that opens a page carries at its end. */
export function Chevron() {
  return (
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
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
  )
}

/** The "×" that closes a sheet or a dialog, in the one size the app draws it. */
export function CloseButton({
  label,
  onPress,
  disabled = false,
}: {
  label: string
  onPress: () => void
  disabled?: boolean
}) {
  return (
    <View
      {...pressable(() => {
        if (!disabled) onPress()
      }, label)}
      aria-disabled={disabled}
      width={22}
      height={22}
      flexShrink={0}
      alignItems="center"
      justifyContent="center"
      borderRadius={6}
      backgroundColor={{ default: "transparent", hover: palette.hoverRow }}
      opacity={disabled ? 0.45 : 1}
    >
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke={palette.muted} strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
        <path d="M4 4l8 8M12 4l-8 8" />
      </svg>
    </View>
  )
}

/**
 * A field for a secret: what is typed is drawn as dots until the eye at its end is pressed, and
 * goes back to dots once the field is empty again, so the next secret never starts out readable.
 */
export function SecretInput({
  label,
  placeholder,
  value,
  onChangeText,
  onSubmit,
  disabled = false,
}: {
  label: string
  placeholder: string
  value: string
  onChangeText: (text: string) => void
  onSubmit: () => void
  disabled?: boolean
}) {
  const [revealed, setRevealed] = useState(false)
  const shown = revealed && value !== ""
  return (
    <View
      {...FIELD}
      flex={1}
      minWidth={0}
      flexDirection="row"
      alignItems="center"
      gap={4}
      paddingVertical={0}
      paddingRight={4}
    >
      <Input
        flex={1}
        minWidth={0}
        aria-label={label}
        type={shown ? "text" : "password"}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        placeholder={placeholder}
        placeholderTextColor={FIELD.placeholderTextColor}
        value={value}
        onChangeText={(text) => {
          if (text === "") setRevealed(false)
          onChangeText(text)
        }}
        onSubmitEditing={onSubmit}
        disabled={disabled}
        color={FIELD.color}
        fontFamily={shown ? "mono" : FIELD.fontFamily}
        fontSize={FIELD.fontSize}
        lineHeight={FIELD.lineHeight}
        paddingVertical={FIELD.paddingVertical}
        paddingHorizontal={0}
        backgroundColor="transparent"
        borderWidth={0}
        outline="none"
      />
      <View
        {...pressable(() => {
          if (!disabled && value !== "") setRevealed(!shown)
        }, shown ? `hide the ${label}` : `show the ${label}`, shown)}
        aria-disabled={disabled || value === ""}
        width={26}
        height={26}
        flexShrink={0}
        alignItems="center"
        justifyContent="center"
        borderRadius={6}
        opacity={disabled || value === "" ? 0.45 : 1}
        backgroundColor={{ default: "transparent", hover: palette.hoverRow }}
      >
        <svg
          viewBox="0 0 16 16"
          width={15}
          height={15}
          fill="none"
          stroke={palette.muted}
          strokeWidth={1.4}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" />
          <circle cx="8" cy="8" r="2" />
          {shown ? null : <path d="M2.5 13.5l11-11" />}
        </svg>
      </View>
    </View>
  )
}

/** A row's removal: the trash the duck sheet's memories draw, in the same 26px target. */
export function TrashButton({
  label,
  onPress,
  disabled = false,
}: {
  label: string
  onPress: () => void
  disabled?: boolean
}) {
  return (
    <View
      {...pressable(() => {
        if (!disabled) onPress()
      }, label)}
      aria-disabled={disabled}
      width={26}
      height={26}
      flexShrink={0}
      alignItems="center"
      justifyContent="center"
      borderRadius={7}
      opacity={disabled ? 0.45 : 1}
      backgroundColor={{ hover: palette.line }}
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
  )
}

/**
 * The variables a provider's process starts with, in the app's one row shape (§3): a name, a value,
 * and the trash that drops the row; "Add variable" is a centred row under them. The entries are an
 * ordered list of pairs because a name is a row's own key — renaming one renames the variable, and a
 * name that is still blank when the row loses focus is not a variable yet.
 */
export function EnvRows({
  entries,
  onChange,
  disabled,
}: {
  entries: ReadonlyArray<readonly [string, string]>
  onChange: (next: Array<[string, string]>) => void
  disabled: boolean
}) {
  const [adding, setAdding] = useState(false)
  const [draftName, setDraftName] = useState("")
  const [draftValue, setDraftValue] = useState("")

  const commit = () => {
    const name = draftName.trim()
    if (name === "") return
    onChange([...entries.map(([held, value]) => [held, value] as [string, string]), [name, draftValue]])
    setAdding(false)
    setDraftName("")
    setDraftValue("")
  }

  const replace = (index: number, next: [string, string]) =>
    onChange(entries.map((entry, at) => (at === index ? next : ([entry[0], entry[1]] as [string, string]))))

  return (
    <>
      {entries.map(([name, value], index) => (
        <CardRow key={`${name}:${index}`} first={index === 0}>
          <NameInput
            label={`name of ${name}`}
            value={name}
            disabled={disabled}
            onChange={(next) => replace(index, [next, value])}
          />
          <ValueInput
            label={`value for ${name}`}
            value={value}
            disabled={disabled}
            onChange={(next) => replace(index, [name, next])}
          />
          <TrashButton
            label={`remove ${name}`}
            disabled={disabled}
            onPress={() => onChange(entries.filter((_, at) => at !== index).map(([held, heldValue]) => [held, heldValue]))}
          />
        </CardRow>
      ))}
      {!adding ? null : (
        <CardRow first={entries.length === 0}>
          <NameInput
            label="variable name"
            value={draftName}
            disabled={disabled}
            onChange={setDraftName}
            onBlur={commit}
          />
          <ValueInput
            label="variable value"
            value={draftValue}
            disabled={disabled}
            onChange={setDraftValue}
            onBlur={commit}
          />
          <TrashButton
            label="cancel this variable"
            disabled={disabled}
            onPress={() => {
              setAdding(false)
              setDraftName("")
              setDraftValue("")
            }}
          />
        </CardRow>
      )}
      <View
        {...pressable(() => {
          if (!disabled) setAdding(true)
        }, "add variable")}
        aria-disabled={disabled || adding}
        justifyContent="center"
        paddingVertical={11}
        borderTopWidth={entries.length === 0 && !adding ? 0 : 1}
        borderTopColor={palette.line}
        opacity={disabled || adding ? 0.45 : 1}
        backgroundColor={{ hover: palette.paper2 }}
      >
        <Text {...LINK} color={palette.muted}>
          + add variable
        </Text>
      </View>
    </>
  )
}

/** The name half of a variable row: a mono control, so a NAME reads as code. */
function NameInput({
  label,
  value,
  disabled,
  onChange,
  onBlur,
}: {
  label: string
  value: string
  disabled: boolean
  onChange: (next: string) => void
  onBlur?: () => void
}) {
  return (
    <TextArea
      aria-label={label}
      value={value}
      onChangeText={onChange}
      onBlur={onBlur}
      placeholder="NAME"
      rows={1}
      width={150}
      flexShrink={0}
      disabled={disabled}
      {...FIELD}
    />
  )
}

/** The value half of a variable row. */
function ValueInput({
  label,
  value,
  disabled,
  onChange,
  onBlur,
}: {
  label: string
  value: string
  disabled: boolean
  onChange: (next: string) => void
  onBlur?: () => void
}) {
  return (
    <TextArea
      aria-label={label}
      value={value}
      onChangeText={onChange}
      onBlur={onBlur}
      placeholder="value"
      rows={1}
      flex={1}
      disabled={disabled}
      {...FIELD}
    />
  )
}

/** A choice that is on or off: it reports the state, it does not act as a plain button. */
export function ChipButton({
  label,
  on,
  onPress,
  disabled,
}: {
  label: string
  on: boolean
  onPress: () => void
  disabled: boolean
}) {
  return (
    <View
      {...pressable(
        () => {
          if (!disabled) onPress()
        },
        label,
        on,
      )}
      aria-disabled={disabled}
      borderWidth={1}
      borderColor={{ default: on ? palette.accentLine : palette.line2, hover: on ? palette.accent : palette.faint }}
      backgroundColor={on ? palette.accentSoft : palette.card}
      borderRadius={7}
      paddingVertical={5}
      paddingHorizontal={8}
      opacity={disabled ? 0.5 : 1}
    >
      <Text {...CHIP} color={on ? palette.accentDark : palette.muted}>
        {label}
      </Text>
    </View>
  )
}

/** A text control: a verb that belongs to one row. */
export function Verb({
  label,
  onPress,
  disabled,
  danger,
}: {
  label: string
  onPress: () => void
  disabled: boolean
  danger?: boolean
}) {
  return (
    <View
      {...pressable(() => {
        if (!disabled) onPress()
      }, label)}
      aria-disabled={disabled}
      borderRadius={5}
      paddingVertical={4}
      paddingHorizontal={5}
      opacity={disabled ? 0.45 : 1}
      backgroundColor={{ hover: palette.line }}
    >
      <Text {...LINK} color={danger ? palette.tra : palette.muted}>
        {label}
      </Text>
    </View>
  )
}

/** The one filled control of the page; `fill` stretches it across the width it is given. */
export function PrimaryButton({
  label,
  onPress,
  disabled,
  fill = false,
}: {
  label: string
  onPress: () => void
  disabled: boolean
  fill?: boolean
}) {
  return (
    <View
      {...pressable(() => {
        if (!disabled) onPress()
      }, label)}
      aria-disabled={disabled}
      alignSelf={fill ? "stretch" : "flex-start"}
      alignItems={fill ? "center" : undefined}
      borderWidth={1}
      borderColor={palette.accentLine}
      borderRadius={7}
      backgroundColor={{ default: palette.accent, hover: palette.accentDark }}
      paddingVertical={7}
      paddingHorizontal={12}
      opacity={disabled ? 0.5 : 1}
    >
      <Text {...CHIP} fontSize={9} lineHeight="9px" color={palette.sendOn}>
        {label}
      </Text>
    </View>
  )
}

/** A switch on one row: whether a model shows in the picker, whether a provider is used. */
export function Toggle({
  label,
  checked,
  onToggle,
  disabled,
}: {
  label: string
  checked: boolean
  onToggle: () => void
  disabled: boolean
}) {
  return (
    <View
      {...switchable(
        () => {
          if (!disabled) onToggle()
        },
        label,
        checked,
      )}
      aria-disabled={disabled}
      opacity={disabled ? 0.55 : 1}
      flexDirection="row"
      alignItems="center"
      gap={6}
      paddingVertical={4}
      paddingHorizontal={7}
      borderWidth={1}
      borderColor={checked ? palette.accentLine : palette.line2}
      borderRadius={5}
      backgroundColor={checked ? palette.accentSoft : palette.card}
    >
      <Text {...CHIP} color={checked ? palette.accentDark : palette.faint}>
        {checked ? "on" : "off"}
      </Text>
    </View>
  )
}

/** A small state word on the right of a row: "Update available", "Added", "Error". */
export function Pill({ label, tone = "plain" }: { label: string; tone?: "plain" | "accent" | "error" }) {
  const accent = tone === "accent"
  return (
    <View
      borderWidth={1}
      borderColor={accent ? palette.accentLine : tone === "error" ? palette.tra : palette.line2}
      borderRadius={99}
      paddingVertical={2}
      paddingHorizontal={6}
      backgroundColor={accent ? palette.accentSoft : "transparent"}
    >
      <Text {...CHIP} fontSize={8.5} color={accent ? palette.accentDark : tone === "error" ? palette.tra : palette.muted}>
        {label}
      </Text>
    </View>
  )
}

/**
 * A provider's mark: a neutral glyph, the name's first letter. The app draws no company's logo and
 * no colour of its own, so every provider reads the same and only the letter tells them apart.
 */
export function ProviderMark({ name, size = 22 }: { name: string; size?: number }) {
  return (
    <View
      width={size}
      height={size}
      flexShrink={0}
      alignItems="center"
      justifyContent="center"
      borderWidth={1}
      borderColor={palette.line2}
      borderRadius={size / 3}
      backgroundColor={palette.card}
    >
      <Text fontFamily="mono" fontSize={size / 2} lineHeight={`${size / 2}px`} fontWeight="600" color={palette.muted}>
        {(name.trim()[0] ?? "?").toUpperCase()}
      </Text>
    </View>
  )
}

/** A provider opens the same detail page from Settings and the full catalog. */
export function ProviderRow({
  provider,
  first,
  onOpen,
}: {
  provider: Provider
  first: boolean
  onOpen: () => void
}) {
  return (
    <CardRow first={first} press={{ run: onOpen, label: `open ${provider.name}` }}>
      <ProviderMark name={provider.name} />
      <View flex={1} minWidth={0}>
        <Text {...NAME} {...LINE}>
          {provider.name}
        </Text>
        <Text {...META} {...LINE} marginTop={3}>
          {provider.status.line}
        </Text>
      </View>
      {provider.key && (
        <Text {...LINK}>{provider.key.saved ? "Key saved" : provider.key.source ? "Environment key" : "Add API key"}</Text>
      )}
      {provider.version?.available === undefined ? null : (
        <Pill label="Update available" tone="accent" />
      )}
      <Chevron />
    </CardRow>
  )
}
