import type { InstalledSkill, MarketEntry, MarketInspection, MarketQuery, MarketTarget } from "@duck/contracts"
import type { ReactNode } from "react"
import { useEffect, useRef, useState } from "react"
import { Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import { Avatar } from "./Avatar"
import { MARKET_FILTER_TIERS, type MarketListKind, type MarketTierFilter } from "./market"
import { pressable } from "./pressable"
import { Segmented } from "./Segmented"

export type MarketPaneProps = {
  entries: readonly MarketEntry[]
  /** The kind the sidebar picked: this pane lists one kind at a time (§9). */
  kind: MarketListKind
  /** The tier the filter starts on; the pane owns the choice from then on. */
  initialTier?: MarketTierFilter
  installedDuckIds: readonly string[]
  skills: readonly InstalledSkill[]
  busy: boolean
  error: string | undefined
  inspection: MarketInspection | undefined
  onList: (query: MarketQuery) => void
  onInspect: (source: string) => void
  /** Opens a look at one catalog duck, before anything is added (§9). */
  onLook: (entryId: string) => void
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

/** The pill a row ends with: `+ add`, or the dashed word that says it is already yours. */
function AddButton({
  name,
  added,
  busy,
  onAdd,
}: {
  name: string
  added: boolean
  busy: boolean
  onAdd: () => void
}) {
  if (added) {
    return (
      <View flexShrink={0} borderWidth={1} borderStyle="dashed" borderColor={palette.line2} borderRadius={7} paddingVertical={6} paddingHorizontal={8}>
        <Text {...CHIP} fontSize={9} color={palette.faint}>
          added
        </Text>
      </View>
    )
  }
  return (
    <View
      {...pressable(() => {
        if (!busy) onAdd()
      }, `add ${name}`)}
      aria-disabled={busy}
      flexShrink={0}
      borderWidth={1}
      borderColor={{ default: palette.line2, hover: palette.accent }}
      borderRadius={7}
      backgroundColor={{ default: palette.card, hover: palette.accentSoft }}
      paddingVertical={6}
      paddingHorizontal={8}
      opacity={busy ? 0.5 : 1}
    >
      <Text {...CHIP} fontSize={9} color={palette.accentDark}>
        + add
      </Text>
    </View>
  )
}

/** The rows under a section head: two columns, each row keeping its own bottom rule. */
function Rows({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View
      role="list"
      aria-label={label}
      display="grid"
      gridTemplateColumns={{ default: "repeat(2, minmax(0, 1fr))", narrow: "minmax(0, 1fr)" }}
      columnGap={24}
      borderTopWidth={1}
      borderTopColor={palette.line}
    >
      {children}
    </View>
  )
}

/** A section's heading line: what the rows under it are, and how many. */
function SectionHead({ title, note }: { title: string; note: string }) {
  return (
    <View flexDirection="row" alignItems="baseline" justifyContent="space-between" gap={16} marginTop={26} marginBottom={11}>
      <Text {...KICKER} fontSize={10.5} letterSpacing={1.26} fontWeight="500">
        {title}
      </Text>
      <Text fontFamily="mono" fontSize={10.5} lineHeight="12px" color={palette.faint}>
        {note}
      </Text>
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
  kind,
  initialTier = "all",
  installedDuckIds,
  skills,
  busy,
  error,
  inspection,
  onList,
  onLook,
  onInspect,
  onInstall,
  onUninstall,
  onUpdate,
}: MarketPaneProps) {
  const [query, setQuery] = useState("")
  /** The link the person pasted into the source row. */
  const [source, setSource] = useState("")
  /** The tier the available list is narrowed to; featured entries have their own shelf. */
  const [tier, setTier] = useState<MarketTierFilter>(initialTier)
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
      // Every kind is asked for at once: the two lists and their counts are one answer.
      const text = query.trim()
      list.current(text === "" ? {} : { query: text })
    }, 200)
    return () => clearTimeout(timer)
  }, [query])

  const listed = entries.filter((entry) => entry.kind === kind)

  const inspectionKey =
    inspection === undefined ? "" : `${inspection.kind}:${inspection.entryId ?? inspection.name}:${inspection.commit}`
  const visible = inspection !== undefined && dismissed !== inspectionKey ? inspection : undefined
  const target = source.trim()

  const inspect = () => {
    if (busy || target === "") return
    setInspected(target)
    onInspect(target)
  }

  const added = (entry: MarketEntry): boolean =>
    entry.kind === "duck"
      ? installedDuckIds.includes(entry.id)
      : entry.kind === "skill"
        ? skills.some((skill) => skill.name === entry.id || skill.name === entry.name)
        : false

  const featured = listed.filter((entry) => entry.tier === "featured" && !added(entry))
  const yours = listed.filter(added)
  const available = listed.filter(
    (entry) => !added(entry) && entry.tier !== "featured" && (tier === "all" || entry.tier === tier),
  )
  /** A pasted address is inspected, not searched for: it names something no row lists yet. */
  const link = /^[\w.-]+\/[\w.-]+$|:\/\/|^git@/.test(query.trim())

  const row = (entry: MarketEntry) => (
    <View
      key={entry.id}
      role="listitem"
      flexDirection="row"
      alignItems="center"
      gap={12}
      paddingVertical={12}
      paddingHorizontal={2}
      minWidth={0}
      borderBottomWidth={1}
      borderBottomColor={palette.line}
    >
      <View
        {...(entry.kind === "duck"
          ? { ...pressable(() => onLook(entry.id), `look at ${entry.name}`), "aria-disabled": busy }
          : {})}
        flexDirection="row"
        alignItems="center"
        gap={12}
        minWidth={0}
        flex={1}
        opacity={entry.kind === "duck" && busy ? 0.5 : 1}
      >
        {entry.kind === "duck" ? <Avatar name={entry.name} tint="duck" /> : null}
        <View flex={1} minWidth={0}>
          <View flexDirection="row" alignItems="center" gap={6}>
            <Text {...NAME} {...ELLIPSIS} flexShrink={1}>
              {entry.name}
            </Text>
            {entry.tier === "verified" ? (
              <Chip label="verified" color={palette.infoFg} background={palette.infoBg} border={palette.infoLine} />
            ) : null}
          </View>
          <Text {...DIM} {...ELLIPSIS} marginTop={2}>
            {entry.description === "" ? entry.tagline : entry.description}
          </Text>
        </View>
      </View>
      {added(entry) ? (
        <Verb text="update" label={`update ${entry.name}`} onPress={() => onUpdate(entry.id)} disabled={busy} />
      ) : null}
      {added(entry) && entry.kind !== "duck" ? (
        <Verb
          text="remove"
          label={`uninstall ${entry.name}`}
          onPress={() => onUninstall(entry.id)}
          disabled={busy}
          danger
        />
      ) : null}
      <AddButton name={entry.name} added={added(entry)} busy={busy} onAdd={() => onInstall({ entryId: entry.id })} />
    </View>
  )

  return (
    <View flexDirection="column" maxWidth={940} width="100%" paddingBottom={80}>
      <View borderBottomWidth={1} borderBottomColor={palette.line} paddingBottom={16}>
        <View
          flexDirection={{ default: "row", phone: "column" }}
          alignItems={{ default: "center", phone: "flex-start" }}
          justifyContent="space-between"
          gap={{ default: 16, phone: 12 }}
        >
          <Text
            role="heading"
            aria-level={1}
            display="block"
            flexShrink={1}
            fontFamily="sans"
            fontSize={30}
            lineHeight="33px"
            fontWeight="600"
            letterSpacing={-0.45}
            color={palette.ink}
          >
            {kind === "duck" ? "Ducks, ready to join." : "Skills teach one thing."}
          </Text>
          <Segmented label="filter by tier" options={MARKET_FILTER_TIERS} value={tier} onChange={setTier} />
        </View>
        <Text display="block" maxWidth="62ch" marginTop={8} fontSize={12.5} lineHeight="20px" color={palette.muted}>
          {kind === "duck"
            ? "A duck is a name, a title, one instruction and what it may do. Adding one puts it in your library; you choose the channels it joins. A duck can also be a YAML file in your duck files folder, which settings names."
            : "A skill is a small instruction a duck carries: how to read a diff, how to rebuild a canvas. Ducks start empty; a skill is the first thing they know."}
        </Text>
      </View>

      <View flexDirection="row" alignItems="center" gap={8} marginTop={16}>
        <TextArea
          {...FIELD}
          aria-label="search the marketplace"
          placeholder={`search ${kind === "duck" ? "ducks" : "skills"} — or paste a link`}
          value={query}
          onChangeText={(text) => {
            setQuery(text.replace(/\n/g, ""))
            setSource(text.replace(/\n/g, ""))
          }}
          rows={1}
          flex={1}
          minWidth={0}
          disabled={busy}
        />
        {link ? <Verb text="open link" label="inspect the source" onPress={inspect} disabled={busy} /> : null}
      </View>

      {error === undefined ? null : (
        <View marginTop={10} borderWidth={1} borderColor={palette.warnLine} borderRadius={8} backgroundColor={palette.warnBg} paddingVertical={8} paddingHorizontal={9}>
          <Text fontSize={11} lineHeight="15.5px" color={palette.warnFg}>
            {error}
          </Text>
        </View>
      )}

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

      {featured.length === 0 ? null : (
        <>
          <SectionHead title="featured" note="picked for you" />
          <View display="grid" gridTemplateColumns={{ default: "repeat(3, minmax(0, 1fr))", narrow: "repeat(2, minmax(0, 1fr))", phone: "minmax(0, 1fr)" }} gap={12} role="list" aria-label="featured">
            {featured.map((entry) => (
              <View
                key={entry.id}
                role="listitem"
                position="relative"
                flexDirection="column"
                gap={6}
                borderWidth={1}
                borderColor={palette.line}
                borderRadius={13}
                backgroundColor={palette.card}
                paddingTop={14}
                paddingHorizontal={15}
                paddingBottom={13}
              >
                <View flexDirection="row" alignItems="flex-start" justifyContent="space-between" gap={8}>
                  {entry.kind === "duck" ? (
                    <View
                      {...pressable(() => onLook(entry.id), `look at ${entry.name}`)}
                      aria-disabled={busy}
                      opacity={busy ? 0.5 : 1}
                    >
                      <Avatar name={entry.name} tint="duck" />
                    </View>
                  ) : (
                    <View />
                  )}
                  <AddButton name={entry.name} added={false} busy={busy} onAdd={() => onInstall({ entryId: entry.id })} />
                </View>
                <View
                  {...(entry.kind === "duck"
                    ? { ...pressable(() => onLook(entry.id), `look at ${entry.name}`), "aria-disabled": busy }
                    : {})}
                  alignSelf="flex-start"
                  marginTop={3}
                  opacity={entry.kind === "duck" && busy ? 0.5 : 1}
                >
                  <Text {...NAME} fontSize={13.5}>
                    {entry.name}
                  </Text>
                </View>
                {entry.author === "" ? null : (
                  <Text fontSize={10.5} lineHeight="14px" color={palette.faint}>
                    by {entry.author}
                  </Text>
                )}
                <Text fontSize={12} lineHeight="18.6px" color={palette.muted} marginTop={4}>
                  {entry.featured?.blurb ?? entry.description}
                </Text>
                {entry.tags.length === 0 ? null : (
                  <View flexDirection="row" flexWrap="wrap" gap={6} paddingTop={9}>
                    {entry.tags.map((tag) => (
                      <Chip key={tag} label={tag} color={palette.faint} />
                    ))}
                  </View>
                )}
              </View>
            ))}
          </View>
        </>
      )}

      {yours.length === 0 ? null : (
        <>
          <SectionHead title={kind === "duck" ? "in your library" : "your skills"} note={String(yours.length)} />
          <Rows label="already added">{yours.map(row)}</Rows>
        </>
      )}

      {available.length === 0 ? null : (
        <>
          <SectionHead title="available" note={String(available.length)} />
          <Rows label="available to add">{available.map(row)}</Rows>
        </>
      )}

      {listed.length === 0 ? (
        <Text {...EMPTY}>{query.trim() === "" ? "nothing here yet" : "nothing matches that search"}</Text>
      ) : null}
    </View>
  )
}
