import { CustomAgentSchema, type CustomAgent } from "@duck/contracts"
import { useState } from "react"
import { Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import { CHIP, EMPTY, Field, FIELD, LABEL, NOTE, PrimaryButton, Verb } from "./page-parts"
import { pressable } from "./pressable"

/**
 * The arguments of a command line, as the dialog reads them (§3): spaces separate them, and quotes
 * keep a space inside one. Nothing is unquoted twice; a quoted run keeps its inner text as typed.
 */
export function splitArguments(text: string): string[] {
  const args: string[] = []
  let held = ""
  let quoted = false
  for (const character of text.trim()) {
    if (character === '"') {
      quoted = !quoted
      continue
    }
    if (character === " " && !quoted) {
      if (held !== "") args.push(held)
      held = ""
      continue
    }
    held += character
  }
  if (held !== "") args.push(held)
  return args
}

/** The arguments a person typed, back in one line, so an edit shows what was saved (§3). */
export function joinArguments(args: readonly string[]): string {
  return args.map((arg) => (arg.includes(" ") ? `"${arg}"` : arg)).join(" ")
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
 * "Custom ACP agent" (§3): the one place a person points the app at an agent by hand. It knows no
 * storage of its own; it emits the value its fields describe, and the id it emits is the id the
 * provider that appears gets, so it cannot change once written.
 */
export function CustomAgentDialog({ agent, busy, onSubmit, onCancel }: CustomAgentDialogProps) {
  const [name, setName] = useState(agent?.name ?? "")
  const [id, setId] = useState(agent?.id ?? "")
  const [command, setCommand] = useState(agent?.command ?? "")
  const [args, setArgs] = useState(joinArguments(agent?.args ?? []))
  const [usage, setUsage] = useState(agent?.usageCommand ?? "")
  const [env, setEnv] = useState<Record<string, string>>(agent?.env ?? {})
  const [variable, setVariable] = useState("")
  const [value, setValue] = useState("")

  const candidate: CustomAgent = {
    id: id.trim(),
    name: name.trim(),
    command: command.trim(),
    args: splitArguments(args),
    env,
    ...(usage.trim() === "" ? {} : { usageCommand: usage.trim() }),
  }
  // The id rule is the contract's, not a second copy of it: a value it refuses cannot be submitted.
  const valid = CustomAgentSchema.safeParse(candidate).success

  const addVariable = () => {
    const key = variable.trim()
    if (key === "") return
    setEnv({ ...env, [key]: value })
    setVariable("")
    setValue("")
  }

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
        width={520}
        maxWidth="100%"
        maxHeight="100%"
        overflow="scroll"
        gap={14}
        padding={22}
        borderWidth={1}
        borderColor={palette.line2}
        borderRadius={10}
        backgroundColor={palette.paper}
      >
        <View>
          <Text fontSize={17} lineHeight="22px" fontWeight="700" color={palette.ink}>
            Custom ACP agent
          </Text>
          <Text fontSize={15} lineHeight="21px" color={palette.muted} marginTop={5}>
            Any agent that speaks the Agent Client Protocol.
          </Text>
        </View>

        <Field label="Display name">
          <TextArea
            aria-label="display name"
            value={name}
            onChangeText={setName}
            rows={1}
            disabled={busy}
            placeholder="a name to show in the list"
            {...FIELD}
          />
        </Field>

        <Field label="Agent ID">
          <TextArea
            aria-label="agent id"
            value={id}
            onChangeText={setId}
            rows={1}
            disabled={busy || agent !== undefined}
            placeholder="lowercase-letters-numbers-hyphens"
            opacity={agent === undefined ? 1 : 0.6}
            {...FIELD}
          />
        </Field>
        <Text {...NOTE} marginTop={-8}>
          Lowercase letters, numbers, or hyphens. You cannot change it later.
        </Text>

        <Field label="Command *">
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
        <Text {...NOTE} marginTop={-8}>
          The program to start. The app looks for it on your PATH.
        </Text>

        <Field label="Arguments">
          <TextArea
            aria-label="arguments"
            value={args}
            onChangeText={setArgs}
            rows={2}
            disabled={busy}
            placeholder="acp --port 0"
            {...FIELD}
          />
        </Field>
        <Text {...NOTE} marginTop={-8}>
          Separate arguments with spaces. Put quotes around an argument that has spaces.
        </Text>

        <View>
          <Text {...LABEL} marginBottom={6}>
            environment variables
          </Text>
          {Object.entries(env).map(([held, heldValue]) => (
            <View key={held} flexDirection="row" alignItems="center" gap={8} paddingVertical={3}>
              <Text fontFamily="mono" fontSize={11} lineHeight="15px" color={palette.muted} width={150}>
                {held}
              </Text>
              <TextArea
                aria-label={`value for ${held}`}
                value={heldValue}
                onChangeText={(next) => setEnv({ ...env, [held]: next })}
                rows={1}
                flex={1}
                disabled={busy}
                {...FIELD}
              />
              <Verb
                label="remove"
                onPress={() =>
                  setEnv(Object.fromEntries(Object.entries(env).filter(([other]) => other !== held)))
                }
                disabled={busy}
                danger
              />
            </View>
          ))}
          <View flexDirection="row" alignItems="center" gap={8} marginTop={6}>
            <TextArea
              aria-label="variable name"
              value={variable}
              onChangeText={setVariable}
              rows={1}
              width={150}
              disabled={busy}
              placeholder="NAME"
              {...FIELD}
            />
            <TextArea
              aria-label="variable value"
              value={value}
              onChangeText={setValue}
              rows={1}
              flex={1}
              disabled={busy}
              placeholder="value"
              {...FIELD}
            />
            <Verb
              label="add variable"
              onPress={addVariable}
              disabled={busy || variable.trim() === ""}
            />
          </View>
        </View>

        <Field label="Usage command">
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
        <Text {...NOTE} marginTop={-8}>
          The app sends it at most every 5 minutes and shows the last answer. Use a command that the
          agent answers itself, such as /usage.
        </Text>

        <View flexDirection="row" alignItems="center" gap={10} marginTop={4}>
          <PrimaryButton
            label={agent === undefined ? "add agent" : "save agent"}
            onPress={() => onSubmit(candidate)}
            disabled={busy || !valid}
          />
          <View {...pressable(onCancel, "cancel")} paddingVertical={6} paddingHorizontal={8}>
            <Text {...CHIP} color={palette.muted}>
              cancel
            </Text>
          </View>
          {valid ? null : <Text {...EMPTY}>a name, an id, and a command are needed</Text>}
        </View>
      </View>
    </View>
  )
}
