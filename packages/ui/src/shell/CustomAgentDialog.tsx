import { CustomAgentSchema, type CustomAgent } from "@duck/contracts"
import { useState } from "react"
import { Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import {
  Card,
  CloseButton,
  EMPTY,
  EnvRows,
  Field,
  FIELD,
  LABEL,
  PrimaryButton,
} from "./page-parts"

/**
 * The arguments of a command line, as the dialog reads them (§3): spaces separate them, and quotes
 * keep a run of words together. A quote starts a run; the same quote ends it.
 */
export function splitArguments(text: string): string[] {
  const args: string[] = []
  let held = ""
  let quoted: string | undefined
  let started = false
  for (const letter of text) {
    if (quoted !== undefined) {
      if (letter === quoted) quoted = undefined
      else held += letter
      continue
    }
    if (letter === '"' || letter === "'") {
      quoted = letter
      started = true
      continue
    }
    if (letter === " " || letter === "\t") {
      if (started) args.push(held)
      held = ""
      started = false
      continue
    }
    held += letter
    started = true
  }
  if (started) args.push(held)
  return args
}

/** The same arguments, back on one line, quoted only where a value would otherwise split. */
export function joinArguments(args: readonly string[]): string {
  return args.map((arg) => (arg === "" || /[\s"']/.test(arg) ? `"${arg}"` : arg)).join(" ")
}

export type CustomAgentDialogProps = {
  /** The agent being edited; no value adds a new one, whose id is the one typed here (§3). */
  agent?: CustomAgent
  busy: boolean
  /** Writes the agent; where it lands is the caller's, since an agent is a settings entry (§3). */
  onSubmit: (agent: CustomAgent) => void
  onCancel: () => void
}

/**
 * "Custom ACP agent" (§3): the one place a person points the app at an agent it was not built with.
 * It emits exactly a `CustomAgent` and nothing else — the page that opened it decides where one is
 * saved — and the id rule is the contract's own, so no second copy of it lives here.
 */
export function CustomAgentDialog({ agent, busy, onSubmit, onCancel }: CustomAgentDialogProps) {
  const [name, setName] = useState(agent?.name ?? "")
  const [id, setId] = useState(agent?.id ?? "")
  const [command, setCommand] = useState(agent?.command ?? "")
  const [argumentText, setArgumentText] = useState(joinArguments(agent?.args ?? []))
  const [usage, setUsage] = useState(agent?.usageCommand ?? "")
  const [env, setEnv] = useState<Array<[string, string]>>(Object.entries(agent?.env ?? {}))

  const usageCommand = usage.trim()
  const candidate: CustomAgent = {
    id,
    name,
    command,
    args: splitArguments(argumentText),
    env: Object.fromEntries(env.filter(([held]) => held.trim() !== "")),
    ...(usageCommand === "" ? {} : { usageCommand: usageCommand }),
  }
  // The id rule is the contract's, not a second copy of it: a value it refuses cannot be submitted.
  const valid = CustomAgentSchema.safeParse(candidate).success

  return (
    <View
      position="fixed"
      top={0}
      right={0}
      bottom={0}
      left={0}
      zIndex={44}
      alignItems="center"
      justifyContent="center"
      padding={20}
      backgroundColor="rgba(0,0,0,0.45)"
      role="dialog"
      aria-modal
      aria-label={agent === undefined ? "add a custom ACP agent" : `edit ${agent.name}`}
    >
      <View
        flexDirection="column"
        width={560}
        maxWidth="100%"
        maxHeight="90vh"
        overflow="hidden"
        borderWidth={1}
        borderColor={palette.line2}
        borderRadius={12}
        backgroundColor={palette.paper}
        boxShadow="0 24px 60px rgba(0,0,0,0.45)"
      >
        <View
          flexDirection="row"
          alignItems="flex-start"
          gap={12}
          paddingTop={20}
          paddingBottom={14}
          paddingHorizontal={20}
          borderBottomWidth={1}
          borderBottomColor={palette.line}
          flexShrink={0}
        >
          <View flex={1} minWidth={0}>
            <Text fontSize={17} lineHeight="22px" fontWeight="700" color={palette.ink}>
              Custom ACP agent
            </Text>
            <Text fontSize={13} lineHeight="19px" color={palette.muted} marginTop={4}>
              Any agent that speaks the Agent Client Protocol.
            </Text>
          </View>
          <CloseButton label="close the dialog" onPress={onCancel} disabled={busy} />
        </View>

        <View flexDirection="column" gap={16} overflow="scroll" padding={20} flexShrink={1}>
          <Field label="Display name" required>
            <TextArea
              aria-label="display name"
              value={name}
              onChangeText={setName}
              rows={1}
              disabled={busy}
              placeholder="OhMyPi"
              {...FIELD}
            />
          </Field>

          <Field
            label="Agent ID"
            required
            hint="Lowercase letters, numbers, or hyphens. You cannot change it later."
          >
            <TextArea
              aria-label="agent id"
              value={id}
              onChangeText={setId}
              rows={1}
              disabled={busy || agent !== undefined}
              placeholder="omp"
              opacity={agent === undefined ? 1 : 0.6}
              {...FIELD}
            />
          </Field>

          <Field label="Command" required hint="The program to start. The app looks for it on your PATH.">
            <TextArea
              aria-label="command"
              value={command}
              onChangeText={setCommand}
              rows={1}
              disabled={busy}
              placeholder="/usr/local/bin/an-agent"
              {...FIELD}
            />
          </Field>

          <Field
            label="Arguments"
            hint="Separate arguments with spaces. Put quotes around an argument that has spaces."
          >
            <TextArea
              aria-label="arguments"
              value={argumentText}
              onChangeText={setArgumentText}
              rows={2}
              disabled={busy}
              placeholder="acp --port 0"
              {...FIELD}
            />
          </Field>

          <View flexDirection="column" gap={6}>
            <Text {...LABEL}>environment variables</Text>
            <Card>
              <EnvRows
                entries={env}
                onChange={setEnv}
                disabled={busy}
              />
            </Card>
          </View>

          <Field
            label="Usage command"
            hint="The app sends it at most every 5 minutes and shows the last answer. Use a command that the agent answers itself, such as /usage."
          >
            <TextArea
              aria-label="usage command"
              value={usage}
              onChangeText={setUsage}
              rows={1}
              disabled={busy}
              placeholder="/usage"
              {...FIELD}
            />
          </Field>
        </View>

        <View
          flexDirection="column"
          gap={8}
          paddingVertical={14}
          paddingHorizontal={20}
          borderTopWidth={1}
          borderTopColor={palette.line}
          flexShrink={0}
        >
          {valid ? null : <Text {...EMPTY}>a name, an id, and a command are needed</Text>}
          <PrimaryButton
            label={agent === undefined ? "add agent" : "save agent"}
            onPress={() => onSubmit(candidate)}
            disabled={busy || !valid}
            fill
          />
        </View>
      </View>
    </View>
  )
}
