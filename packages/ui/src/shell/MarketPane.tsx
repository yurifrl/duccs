import type { InstalledSkill, MarketEntry, MarketInspection, MarketQuery, MarketTarget } from "@duck/contracts"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import { pressable } from "./pressable"

export type MarketPaneProps = {
  entries: readonly MarketEntry[]
  installedDuckIds: readonly string[]
  skills: readonly InstalledSkill[]
  busy: boolean
  error: string | undefined
  inspection: MarketInspection | undefined
  onList: (query: MarketQuery) => void
  onInspect: (source: string) => void
  onInstall: (target: MarketTarget) => void
  onUninstall: (entryId: string) => void
  onUpdate: (entryId: string) => void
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

const SEGMENT = {
  fontFamily: "mono",
  fontSize: 11,
  lineHeight: "15px",
  fontWeight: "600",
  letterSpacing: 0.44,
  textTransform: "lowercase",
} as const

const COUNT = {
  fontFamily: "mono",
  fontSize: 9,
  lineHeight: "12px",
  fontWeight: "500",
  color: palette.faint,
} as const

const NAME = {
  fontSize: 12.5,
  lineHeight: "16.5px",
  fontWeight: "600",
  color: palette.ink,
} as const

const DIM = {
  fontSize: 11,
  lineHeight: "15.5px",
  color: palette.faint,
} as const

const ELLIPSIS = {
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
} as const

const MONO = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "13px",
  letterSpacing: 0.28,
  color: palette.faint,
} as const

const CHIP = {
  fontFamily: "mono",
  fontSize: 8.5,
  lineHeight: "8.5px",
  fontWeight: "600",
  letterSpacing: 0.6,
  textTransform: "uppercase",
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
  paddingHorizontal: 2,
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

/** A small bordered word: a tier, a tag, an install state. */
function Chip({
  label,
  color,
  background,
  border,
}: {
  label: string
  color: string
  background?: string
  border?: string
}) {
  return (
    <View
      alignSelf="flex-start"
      borderWidth={1}
      borderColor={border ?? palette.line}
      borderRadius={4}
      backgroundColor={background}
      paddingVertical={2}
      paddingHorizontal={4}
    >
      <Text {...CHIP} color={color}>
        {label}
      </Text>
    </View>
  )
}

/** A mono text control: the small verbs each row carries. */
function Verb({
  text,
  label,
  onPress,
  disabled,
  danger,
}: {
  text: string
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
      paddingVertical={3}
      paddingHorizontal={4}
      opacity={disabled ? 0.45 : 1}
      backgroundColor={{ hover: palette.line }}
    >
      <Text {...LINK} color={danger ? palette.tra : palette.muted}>
        {text}
      </Text>
    </View>
  )
}

function Row({ children }: { children: ReactNode }) {
  return (
    <View role="listitem" flexDirection="column" gap={5} paddingVertical={10} borderTopWidth={1} borderTopColor={palette.line}>
      {children}
    </View>
  )
}

/**
 * The marketplace pane (§9): a catalog is a folder or repository of entries, so
 * this reads rows from a source, inspects what a row would install, and hands
 * the intent back. It never fetches anything itself.
 */
export function MarketPane({
  entries,
  installedDuckIds,
  skills,
  busy,
  error,
  inspection,
  onList,
  onInspect,
  onInstall,
  onUninstall,
  onUpdate,
}: MarketPaneProps) {
  const [kind, setKind] = useState<"duck" | "skill">("duck")
  const [query, setQuery] = useState("")
  /** The link the person pasted into the source row. */
  const [source, setSource] = useState("")
  /** The source string the sheet last asked to inspect, so the install knows it. */
  const [inspected, setInspected] = useState("")
  const [dismissed, setDismissed] = useState<string>("")

  /** The latest listing intent, so a re-render never restarts the debounce. */
  const list = useRef(onList)
  useEffect(() => {
    list.current = onList
  })

  useEffect(() => {
    const timer = setTimeout(() => {
      const text = query.trim()
      list.current(text === "" ? { kind } : { kind, query: text })
    }, 200)
    return () => clearTimeout(timer)
  }, [kind, query])

  const ducks = entries.filter((entry) => entry.kind === "duck")
  const listedSkills = entries.filter((entry) => entry.kind === "skill")

  const inspectionKey =
    inspection === undefined ? "" : `${inspection.kind}:${inspection.entryId ?? inspection.name}:${inspection.commit}`
  const visible = inspection !== undefined && dismissed !== inspectionKey ? inspection : undefined
  const target = source.trim()

  const inspect = () => {
    if (busy || target === "") return
    setInspected(target)
    onInspect(target)
  }

  const segment = (next: "duck" | "skill", label: string, count: number) => {
    const on = kind === next
    return (
      <View
        {...pressable(() => setKind(next), `list ${label}`, on)}
        flexDirection="row"
        alignItems="center"
        gap={9}
        width="100%"
        paddingVertical={7}
        paddingHorizontal={8}
        borderRadius={8}
        backgroundColor={on ? palette.card : { hover: palette.hoverRow }}
        boxShadow={on ? `inset 0 0 0 1px ${palette.line}` : undefined}
      >
        <Text {...SEGMENT} color={on ? palette.ink : palette.muted}>
          {label}
        </Text>
        <Text {...COUNT} marginLeft="auto" color={on ? palette.muted : palette.faint}>
          {count}
        </Text>
      </View>
    )
  }

  return (
    <View flexDirection="column" flex={1} minHeight={0}>
      <View paddingHorizontal={8} paddingBottom={8}>
        <Text {...KICKER}>marketplace</Text>
      </View>

      {error === undefined ? null : (
        <View
          marginTop={10}
          marginHorizontal={8}
          borderWidth={1}
          borderColor={palette.warnLine}
          borderRadius={8}
          backgroundColor={palette.warnBg}
          paddingVertical={8}
          paddingHorizontal={9}
        >
          <Text fontSize={11} lineHeight="15.5px" color={palette.warnFg}>
            {error}
          </Text>
        </View>
      )}

      <View flexDirection="row" alignItems="center" gap={6} paddingHorizontal={8}>
        <TextArea
          {...FIELD}
          aria-label="marketplace source"
          placeholder="owner/repo or a source url"
          value={source}
          onChangeText={setSource}
          rows={1}
          flex={1}
          minWidth={0}
          disabled={busy}
        />
        <Verb text="inspect" label="inspect the source" onPress={inspect} disabled={busy || target === ""} />
      </View>

      <View flexDirection="column" gap={2} marginTop={12}>
        {segment("duck", "ducks", ducks.length)}
        {segment("skill", "skills", listedSkills.length)}
      </View>

      <View marginTop={10} paddingHorizontal={8}>
        <TextArea
          {...FIELD}
          aria-label="search the marketplace"
          placeholder={`search ${kind === "duck" ? "ducks" : "skills"}`}
          value={query}
          onChangeText={setQuery}
          rows={1}
          width="100%"
          disabled={busy}
        />
      </View>

      {visible === undefined ? null : (
        <View
          marginTop={10}
          marginHorizontal={8}
          borderWidth={1}
          borderColor={palette.line}
          borderRadius={8}
          backgroundColor={palette.card}
          paddingVertical={9}
          paddingHorizontal={9}
          gap={5}
        >
          <View flexDirection="row" alignItems="flex-start" gap={6}>
            <View flexDirection="column" flex={1} minWidth={0}>
              <Text {...MONO}>{visible.kind}</Text>
              <Text {...NAME} {...ELLIPSIS}>
                {visible.name}
              </Text>
              <Text {...MONO}>{visible.commit.slice(0, 8)}</Text>
            </View>
            <View
              {...pressable(() => setDismissed(inspectionKey), "close the inspection")}
              width={18}
              height={18}
              alignItems="center"
              justifyContent="center"
              borderRadius={5}
              backgroundColor={{ hover: palette.line }}
            >
              <Text fontFamily="mono" fontSize={11} lineHeight="11px" fontWeight="600" color={palette.muted}>
                ×
              </Text>
            </View>
          </View>

          {visible.needs.length === 0 ? null : (
            <View flexDirection="column" gap={2}>
              <Text {...MONO} letterSpacing={0.6} textTransform="uppercase">
                installing this needs
              </Text>
              {visible.needs.map((need) => (
                <View key={need} flexDirection="row" alignItems="flex-start" gap={5}>
                  <Text {...DIM} fontFamily="mono" fontSize={9.5} lineHeight="14px">
                    ·
                  </Text>
                  <Text fontSize={11} lineHeight="15.5px" color={palette.slate} flex={1}>
                    {need}
                  </Text>
                </View>
              ))}
            </View>
          )}

          <View
            {...pressable(
              () => {
                if (busy) return
                if (visible.entryId !== undefined) onInstall({ entryId: visible.entryId })
                else if (inspected !== "") onInstall({ source: inspected })
                else if (target !== "") onInstall({ source: target })
              },
              `install ${visible.name}`,
            )}
            aria-disabled={busy || (visible.entryId === undefined && inspected === "" && target === "")}
            alignSelf="flex-start"
            borderWidth={1}
            borderColor={palette.accentLine}
            borderRadius={7}
            backgroundColor={{ default: palette.accent, hover: palette.accentDark }}
            paddingVertical={6}
            paddingHorizontal={10}
            opacity={busy || (visible.entryId === undefined && inspected === "" && target === "") ? 0.5 : 1}
          >
            <Text {...CHIP} fontSize={9} lineHeight="9px" color={palette.sendOn}>
              install
            </Text>
          </View>
        </View>
      )}

      <View role="list" aria-label="catalog entries" marginTop={12} paddingHorizontal={8}>
        {entries.length === 0 ? (
          <Text {...EMPTY}>nothing in this catalog yet</Text>
        ) : (
          entries.map((entry) => {
            const installed =
              entry.kind === "duck"
                ? installedDuckIds.includes(entry.name)
                : entry.kind === "skill"
                  ? skills.some((skill) => skill.name === entry.name)
                  : false
            return (
              <Row key={entry.id}>
                <View flexDirection="row" alignItems="center" gap={5}>
                  <Text {...NAME} {...ELLIPSIS} flexShrink={1}>
                    {entry.name}
                  </Text>
                  {entry.tier === "featured" ? (
                    <Chip
                      label="featured"
                      color={palette.accentDark}
                      background={palette.accentSoft}
                      border={palette.accentLineSoft}
                    />
                  ) : entry.tier === "verified" ? (
                    <Chip label="verified" color={palette.infoFg} background={palette.infoBg} border={palette.infoLine} />
                  ) : (
                    <Chip label="community" color={palette.faint} background={palette.card} border={palette.line2} />
                  )}
                  {installed ? <Chip label="installed" color={palette.faint} /> : null}
                </View>

                <Text {...DIM} {...ELLIPSIS}>
                  {entry.tagline}
                </Text>
                <Text {...MONO} {...ELLIPSIS}>
                  {entry.author} · {entry.license}
                </Text>

                {entry.tags.length === 0 ? null : (
                  <View flexDirection="row" flexWrap="wrap" gap={4}>
                    {entry.tags.map((tag) => (
                      <Chip key={tag} label={tag} color={palette.faint} />
                    ))}
                  </View>
                )}

                <View flexDirection="row" alignItems="center" gap={8}>
                  <Verb text="update" label={`update ${entry.name}`} onPress={() => onUpdate(entry.id)} disabled={busy} />
                  <Verb
                    text="uninstall"
                    label={`uninstall ${entry.name}`}
                    onPress={() => onUninstall(entry.id)}
                    disabled={busy}
                    danger
                  />
                </View>
              </Row>
            )
          })
        )}
      </View>
    </View>
  )
}
