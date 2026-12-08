import type { ChangeRecord, ReactionRecord, ReactionStatus, ReplayResult, ResolvedPrompt } from "@duck/contracts"
import { useState, type ReactNode } from "react"
import { Text, View } from "tamagui"

import { PartView } from "../catalog"
import { palette } from "../theme"
import { pressable } from "./pressable"

export type WorkshopProps = {
  duckName: string
  /** What `prompt.resolve` answered; absent until it is asked for (§8). */
  resolved: ResolvedPrompt | undefined
  /** The room's recorded changes, newest first, each of which can be replayed (§8). */
  changes: readonly ChangeRecord[]
  /** Every duck the core woke for a change, and what became of it (§8). */
  records: readonly ReactionRecord[]
  /** The last replay, in a scratch conversation that posted nothing (§8). */
  replay: ReplayResult | undefined
  busy: boolean
  onResolve: () => void
  onRunChange: (changeId: string) => void
  onClose: () => void
}

const KICKER = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "12.35px",
  fontWeight: "600",
  letterSpacing: 1.33,
  textTransform: "uppercase",
  color: palette.faint,
} as const

const LABEL = {
  fontFamily: "mono",
  fontSize: 8.5,
  lineHeight: "8.5px",
  fontWeight: "600",
  letterSpacing: 0.94,
  textTransform: "uppercase",
  color: palette.faint,
} as const

const NOTE = {
  fontFamily: "mono",
  fontSize: 9,
  lineHeight: "13.5px",
  fontWeight: "500",
  letterSpacing: 0.18,
  color: palette.faint,
} as const

const META = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "14px",
  fontWeight: "500",
  letterSpacing: 0.19,
  color: palette.muted,
} as const

/** Prompt text and diffs keep their own line breaks; this is the one place they run. */
const PRE = {
  fontFamily: "mono",
  fontSize: 10.5,
  lineHeight: "16.8px",
  fontWeight: "400",
  letterSpacing: 0.1,
  color: palette.slate,
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
} as const

const PILL = {
  fontFamily: "mono",
  fontSize: 8.5,
  lineHeight: "8.5px",
  fontWeight: "600",
  letterSpacing: 0.51,
  textTransform: "uppercase",
} as const

const STATUS_TONE: Record<ReactionStatus, { background: string; color: string }> = {
  ok: { background: palette.accentSoft, color: palette.accentDark },
  error: { background: palette.traSoft, color: palette.tra },
  interrupted: { background: palette.synSoft, color: palette.syn },
  parked: { background: palette.datSoft, color: palette.dat },
  dropped: { background: palette.paper2, color: palette.faint },
}

function Button({
  text,
  name,
  primary,
  disabled,
  onPress,
}: {
  text: string
  /** The accessible name, when the visible text alone is ambiguous in a list. */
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
        name === undefined ? text : name,
      )}
      aria-disabled={disabled}
      opacity={disabled ? 0.5 : 1}
      paddingVertical={6}
      paddingHorizontal={10}
      borderRadius={7}
      borderWidth={1}
      borderColor={primary ? palette.accent : palette.line2}
      backgroundColor={primary ? palette.accent : palette.card}
    >
      <Text
        fontFamily="mono"
        fontSize={9.5}
        lineHeight="9.5px"
        fontWeight="600"
        letterSpacing={0.57}
        textTransform="uppercase"
        color={primary ? palette.sendOn : palette.muted}
      >
        {text}
      </Text>
    </View>
  )
}

function Section({ kicker, aside, children }: { kicker: string; aside?: string; children: ReactNode }) {
  return (
    <View
      backgroundColor={palette.card}
      borderWidth={1}
      borderColor={palette.line}
      borderRadius={10}
      paddingVertical={13}
      paddingHorizontal={13}
    >
      <View flexDirection="row" alignItems="baseline" gap={9}>
        <Text flex={1} {...KICKER}>
          {kicker}
        </Text>
        {aside === undefined ? null : <Text {...NOTE}>{aside}</Text>}
      </View>
      <View marginTop={11} gap={10}>
        {children}
      </View>
    </View>
  )
}

function Pill({ text, background, color }: { text: string; background: string; color: string }) {
  return (
    <View paddingVertical={3} paddingHorizontal={6} borderRadius={4} backgroundColor={background}>
      <Text {...PILL} color={color}>
        {text}
      </Text>
    </View>
  )
}

function money(usd: number): string {
  if (usd === 0) return "$0"
  return usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(2)}`
}

function span(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(2)}s`
}

function clock(at: number): string {
  const date = new Date(at)
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, "0"))
    .join(":")
}

/** The step marks as elapsed time since the turn's first mark, in the order they happened (§8). */
function marks(timings: Record<string, number>): string {
  const steps = Object.entries(timings).sort((left, right) => left[1] - right[1])
  if (steps.length === 0) return "no step marks"
  const [first] = steps
  return steps.map(([name, at]) => `${name} +${span(at - first[1])}`).join(" · ")
}

/** What one recorded change says about itself: when, which hash, and how much text (§4, §8). */
function changeNote(change: ChangeRecord): string {
  const head = `${clock(change.at)} · ${change.hash.slice(0, 7)} · `
  if (change.deleted === true) return `${head}deleted`
  if (change.tooLarge === true) return `${head}too large to diff`
  if (change.diff === undefined) return `${head}no diff`
  const count = change.diff.split("\n").length
  return `${head}${count} ${count === 1 ? "diff line" : "diff lines"}`
}

/**
 * The prompt workshop (§8): the exact system prompt the core would assemble for
 * one duck, the tools it may call, the input the next turn carries, a replay of
 * a recorded change in a scratch conversation, and the reaction records that say
 * why a duck answered or stayed quiet. It writes nothing; every ask leaves
 * through a callback.
 */
export function Workshop({
  duckName,
  resolved,
  changes,
  records,
  replay,
  busy,
  onResolve,
  onRunChange,
  onClose,
}: WorkshopProps) {
  const [showSystem, setShowSystem] = useState(false)

  const sections = resolved === undefined ? [] : [...resolved.sections].sort((left, right) => left.order - right.order)
  const resolvedTools = resolved === undefined ? [] : resolved.tools

  return (
    <View
      position="fixed"
      top={0}
      right={0}
      bottom={0}
      width={760}
      maxWidth="100vw"
      zIndex={42}
      flexDirection="column"
      backgroundColor={palette.paper}
      borderLeftWidth={1}
      borderLeftColor={palette.line2}
      boxShadow="-42px 0 72px -52px rgba(0,0,0,0.6)"
      role="region"
      aria-label={`prompt workshop for ${duckName}`}
    >
      <View
        paddingTop={13}
        paddingHorizontal={16}
        paddingBottom={13}
        backgroundColor={palette.paper2}
        borderBottomWidth={1}
        borderBottomColor={palette.line}
      >
        <View flexDirection="row" alignItems="center" gap={8}>
          <Text flex={1} {...KICKER}>
            {`prompt workshop · ${duckName}`}
          </Text>
          <View
            {...pressable(() => {
              if (!busy) onClose()
            }, "close the workshop")}
            aria-disabled={busy}
            width={22}
            height={22}
            alignItems="center"
            justifyContent="center"
            borderRadius={11}
            borderWidth={1}
            borderColor={palette.line2}
            backgroundColor={palette.card}
          >
            <Text fontFamily="mono" fontSize={11} lineHeight="11px" color={palette.muted}>
              ×
            </Text>
          </View>
        </View>

        <View flexDirection="row" alignItems="flex-end" gap={12} marginTop={8}>
          <View flex={1} minWidth={0}>
            <Text
              fontFamily="sans"
              fontSize={24}
              lineHeight="27.6px"
              fontWeight="700"
              letterSpacing={-0.36}
              color={palette.ink}
            >
              What it would say, and why.
            </Text>
            <Text {...NOTE} marginTop={5}>
              the prompt is read from the duck as it stands; nothing here is saved
            </Text>
          </View>
          <Button text={busy ? "resolving…" : "resolve prompt"} primary disabled={busy} onPress={onResolve} />
        </View>
      </View>

      <View flex={1} overflow="auto" paddingTop={15} paddingHorizontal={16} paddingBottom={26} gap={13}>
        <Section
          kicker="the system prompt"
          aside={
            resolved === undefined
              ? undefined
              : `${sections.length} ${sections.length === 1 ? "section" : "sections"} · ${resolved.estimate.tokens} tokens · ${money(resolved.estimate.costUsd)} a turn`
          }
        >
          {resolved === undefined ? (
            <View gap={9}>
              <Text {...NOTE}>resolve the prompt to see the exact text the next turn would carry</Text>
              <View>
                <Button text="resolve prompt" disabled={busy} onPress={onResolve} />
              </View>
            </View>
          ) : (
            <>
              <View flexDirection="row" flexWrap="wrap" alignItems="center" gap={6}>
                {resolved.model === undefined ? (
                  <Pill text="runs code, no model" background={palette.paper2} color={palette.slate} />
                ) : (
                  <>
                    <Pill
                      text={`${resolved.model.provider}/${resolved.model.model}`}
                      background={palette.paper2}
                      color={palette.slate}
                    />
                    <Pill
                      text={
                        resolved.model.thinking === undefined
                          ? "thinking default"
                          : `thinking ${resolved.model.thinking}`
                      }
                      background={palette.paper2}
                      color={palette.slate}
                    />
                  </>
                )}
                <Pill
                  text={`${resolvedTools.length} ${resolvedTools.length === 1 ? "tool" : "tools"}`}
                  background={palette.paper2}
                  color={palette.slate}
                />
                {resolved.roomId === undefined ? null : (
                  <Pill text={`room ${resolved.roomId}`} background={palette.paper2} color={palette.slate} />
                )}
                <View flex={1} />
                <Button
                  text={showSystem ? "hide the assembled prompt" : "show the assembled prompt"}
                  onPress={() => setShowSystem(!showSystem)}
                />
              </View>

              {showSystem ? (
                <View
                  paddingVertical={10}
                  paddingHorizontal={11}
                  backgroundColor={palette.paper}
                  borderWidth={1}
                  borderColor={palette.line}
                  borderRadius={8}
                  maxHeight={320}
                  overflow="auto"
                >
                  <Text {...PRE}>{resolved.system}</Text>
                </View>
              ) : null}

              <View gap={7}>
                {sections.length === 0 ? (
                  <Text {...NOTE}>the core joined no section — this duck has no prompt at all</Text>
                ) : (
                  sections.map((section) => (
                    <View
                      key={section.id}
                      borderTopWidth={1}
                      borderTopColor={palette.line}
                      paddingTop={8}
                      gap={5}
                    >
                      <View flexDirection="row" alignItems="baseline" gap={7}>
                        <Text {...NOTE} color={palette.slate}>
                          {`${section.order}. ${section.id}`}
                        </Text>
                        <Pill text={section.source} background={palette.accentSoft} color={palette.accentDark} />
                        {section.sourceId === undefined ? null : (
                          <Text {...NOTE}>{`from ${section.sourceId}`}</Text>
                        )}
                      </View>
                      <Text {...PRE}>{section.text.length === 0 ? "(empty)" : section.text}</Text>
                    </View>
                  ))
                )}
              </View>
            </>
          )}
        </Section>

        <Section
          kicker="tools it may call"
          aside={resolved === undefined ? undefined : `${resolvedTools.length} granted`}
        >
          {resolved === undefined ? (
            <Text {...NOTE}>resolve the prompt to see the tool list</Text>
          ) : resolvedTools.length === 0 ? (
            <Text {...NOTE}>no capability granted this duck a tool — it answers in text only</Text>
          ) : (
            <View gap={7}>
              {resolvedTools.map((tool) => (
                <View
                  key={tool.name}
                  flexDirection="row"
                  alignItems="flex-start"
                  gap={8}
                  borderTopWidth={1}
                  borderTopColor={palette.line}
                  paddingTop={7}
                >
                  <View flex={1} minWidth={0}>
                    <Text fontFamily="mono" fontSize={10.5} lineHeight="14px" fontWeight="600" color={palette.ink}>
                      {tool.name}
                    </Text>
                    <Text {...NOTE}>
                      {tool.description.length === 0 ? "no description was registered" : tool.description}
                    </Text>
                  </View>
                  <Pill text={tool.source} background={palette.paper2} color={palette.muted} />
                </View>
              ))}
            </View>
          )}
        </Section>

        <Section kicker="the input the next turn carries">
          {resolved === undefined ? (
            <Text {...NOTE}>resolve the prompt to see the instruction and the room digest</Text>
          ) : (
            <>
              <View flexDirection="row" alignItems="center" gap={7}>
                <Text {...LABEL}>blind</Text>
                <Pill
                  text={resolved.input.blind ? "yes, change only" : "no, it sees the room"}
                  background={resolved.input.blind ? palette.accentSoft : palette.paper2}
                  color={resolved.input.blind ? palette.accentDark : palette.muted}
                />
              </View>
              <View>
                <Text {...LABEL}>instruction</Text>
                <Text marginTop={5} {...PRE}>
                  {resolved.input.instruction.length === 0 ? "(none)" : resolved.input.instruction}
                </Text>
              </View>
              <View>
                <Text {...LABEL}>room digest</Text>
                <Text marginTop={5} {...PRE}>
                  {resolved.input.digest.length === 0 ? "(empty)" : resolved.input.digest}
                </Text>
              </View>
            </>
          )}
        </Section>

        <Section
          kicker="replay a change"
          aside={changes.length === 0 ? undefined : "posts nothing"}
        >
          {changes.length === 0 ? (
            <Text {...NOTE}>no file change has been recorded in this room yet</Text>
          ) : (
            <View gap={7}>
              {changes.map((change) => (
                <View
                  key={change.id}
                  flexDirection="row"
                  alignItems="center"
                  gap={9}
                  borderTopWidth={1}
                  borderTopColor={palette.line}
                  paddingTop={7}
                >
                  <View flex={1} minWidth={0}>
                    <Text fontFamily="mono" fontSize={10.5} lineHeight="14px" fontWeight="600" color={palette.ink}>
                      {change.path}
                    </Text>
                    <Text {...NOTE}>
                      {changeNote(change)}
                    </Text>
                  </View>
                  <Button
                    text="replay"
                    name={`replay the change to ${change.path}`}
                    disabled={busy}
                    onPress={() => onRunChange(change.id)}
                  />
                </View>
              ))}
            </View>
          )}

          {replay === undefined ? (
            <Text {...NOTE}>a replay runs the duck against one change in a scratch conversation</Text>
          ) : (
            <View
              marginTop={3}
              paddingVertical={10}
              paddingHorizontal={11}
              backgroundColor={palette.paper}
              borderWidth={1}
              borderColor={palette.line}
              borderRadius={8}
              gap={8}
            >
              <View flexDirection="row" flexWrap="wrap" alignItems="center" gap={6}>
                <Pill text="replay" background={palette.accentSoft} color={palette.accentDark} />
                <Text {...NOTE}>{`scratch ${replay.conversationId}`}</Text>
                <View flex={1} />
                <Text {...META}>{`${replay.tokens} tokens · ${money(replay.costUsd)}`}</Text>
              </View>
              <Text {...NOTE}>{marks(replay.timings)}</Text>
              {replay.parts.length === 0 ? (
                <Text {...NOTE}>the turn posted nothing — a hook dropped it, or the duck stayed quiet</Text>
              ) : (
                <View gap={8}>
                  {replay.parts.map((part, index) => (
                    <View key={`${replay.conversationId}-${index}`}>
                      <PartView part={part} />
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}
        </Section>

        <Section
          kicker="reaction records"
          aside={
            records.length === 0
              ? undefined
              : `${records.length} ${records.length === 1 ? "wake" : "wakes"}`
          }
        >
          {records.length === 0 ? (
            <Text {...NOTE}>no duck has been woken for a change in this room yet</Text>
          ) : (
            <View gap={7} role="list" aria-label="reaction records">
              {records.map((record) => (
                <View
                  key={record.id}
                  role="listitem"
                  borderTopWidth={1}
                  borderTopColor={palette.line}
                  paddingTop={7}
                  gap={5}
                >
                  <View flexDirection="row" flexWrap="wrap" alignItems="center" gap={6}>
                    <Text fontFamily="mono" fontSize={10.5} lineHeight="14px" fontWeight="600" color={palette.ink}>
                      {record.duckId}
                    </Text>
                    <Pill
                      text={record.status}
                      background={STATUS_TONE[record.status].background}
                      color={STATUS_TONE[record.status].color}
                    />
                    <Pill text={record.queue} background={palette.paper2} color={palette.muted} />
                    {record.hook.drop ? <Pill text="dropped by hook" background={palette.traSoft} color={palette.tra} /> : null}
                    {record.hook.wake.length === 0 ? null : (
                      <Pill
                        text={`woke ${record.hook.wake.length}`}
                        background={palette.accentSoft}
                        color={palette.accentDark}
                      />
                    )}
                    <View flex={1} />
                    <Text {...NOTE}>{clock(record.at)}</Text>
                  </View>
                  <Text {...NOTE} color={palette.slate}>
                    {record.why}
                  </Text>
                  <Text {...NOTE}>{`${record.tokens} tokens · ${money(record.costUsd)} · ${marks(record.timings)}`}</Text>
                </View>
              ))}
            </View>
          )}
        </Section>
      </View>
    </View>
  )
}
