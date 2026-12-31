import {
  type McpServerConfig,
  pickableProviders,
  type Provider,
  type RegisteredCapability,
  type SaveTargetInfo,
  type Settings,
} from "@duck/contracts"
import { useEffect, useState, type ReactNode } from "react"
import { Text, TextArea, View } from "tamagui"

import { applyModeChoice, MODE_CHOICES, type ModeChoice, palette, readModeChoice } from "../theme"
import {
  Card,
  ChipButton,
  EMPTY,
  Field,
  FIELD,
  KICKER,
  LINK,
  META,
  MONO,
  NAME,
  PrimaryButton,
  ProviderRow,
  Section,
  Verb,
} from "./page-parts"
import { pressable } from "./pressable"
import { CapabilitySettings } from "./CapabilitySettings"
import { shortPath } from "./short-path"

export type SettingsPaneProps = {
  /** Optional host-managed account. Credentials never enter the shared settings document. */
  account?: { label: string; management?: ReactNode; onSignOut: () => void }
  storageMode?: import("@duck/contracts").StorageMode
  settings: Settings | undefined
  /** Every provider the sources offer now; the page lists them and its default model picks from them. */
  providers: readonly Provider[]
  capabilities: readonly RegisteredCapability[]
  targets: readonly SaveTargetInfo[]
  /** The home folder, so a path reads as `~/…` (§7). */
  home: string | undefined
  /** The person's own folder of duck files, which is always read (§9). */
  definitionFolder: string | undefined
  busy: boolean
  onLoad: () => void
  onSave: (settings: Settings) => void
  /** Opens the providers page, on one provider when a row was pressed. */
  onOpenProviders: (providerId?: string) => void
  /** The switch for the debug button, when the host hides it until asked. */
  debugButton?: { on: boolean; onChange: (on: boolean) => void }
}

/** Whether the debug button shows on this device. Applies at once. */
function DebugSection({ on, onChange }: NonNullable<SettingsPaneProps["debugButton"]>) {
  return (
    <Section kicker="debug" note="The button that opens the inspector and its tools, on this device.">
      <View flexDirection="row" gap={6} role="group" aria-label="debug button">
        <ChipButton label="hidden" on={!on} onPress={() => onChange(false)} disabled={false} />
        <ChipButton label="shown" on={on} onPress={() => onChange(true)} disabled={false} />
      </View>
    </Section>
  )
}

/** How the app looks on this device: it follows the system unless told otherwise. Applies at once. */
function LookSection() {
  const [choice, setChoice] = useState<ModeChoice>(readModeChoice)
  return (
    <Section kicker="look" note="Light or dark, on this device. System follows what the computer is set to.">
      <View flexDirection="row" gap={6} role="group" aria-label="look">
        {MODE_CHOICES.map((option) => (
          <ChipButton
            key={option}
            label={option}
            on={option === choice}
            onPress={() => {
              applyModeChoice(option)
              setChoice(option)
            }}
            disabled={false}
          />
        ))}
      </View>
    </Section>
  )
}

/**
 * The settings page (§11): the whole settings document, written whole. A key is
 * the one thing the document never carries, so it travels beside it, and the
 * draft is thrown away whenever a fresh document arrives.
 */
export function SettingsPane({
  account,
  storageMode = "local",
  settings,
  providers,
  capabilities,
  targets,
  home,
  definitionFolder,
  busy,
  onLoad,
  onSave,
  onOpenProviders,
  debugButton,
}: SettingsPaneProps) {
  const [draft, setDraft] = useState<Settings | undefined>(settings)
  const [addingServer, setAddingServer] = useState(false)
  const [newServer, setNewServer] = useState("")
  const [newFolder, setNewFolder] = useState("")

  /** A reload wins: a new document identity replaces the draft. */
  useEffect(() => {
    setDraft(settings)
  }, [settings])

  const signedIn = account && (
    <Section
      kicker="Account"
      action={<Verb label="Sign out" onPress={account.onSignOut} disabled={false} />}
    >
      <Text {...MONO}>{account.label}</Text>
      {account.management}
    </Section>
  )

  if (draft === undefined) {
    return (
      <View flexDirection="column" maxWidth={720} width="100%" gap={12}>
        <Text {...KICKER}>settings</Text>
        {signedIn}
        <Text fontSize={14} lineHeight="20px" color={palette.slate}>
          settings have not been read yet
        </Text>
        <PrimaryButton label="load settings" onPress={onLoad} disabled={busy} />
        <LookSection />
        {debugButton && <DebugSection {...debugButton} />}
      </View>
    )
  }

  const addFolder = () => {
    const folder = newFolder.trim()
    if (folder === "" || draft.definitionFolders.includes(folder)) return
    setDraft({ ...draft, definitionFolders: [...draft.definitionFolders, folder] })
    setNewFolder("")
  }

  const setServer = (name: string, config: McpServerConfig) => {
    setDraft({ ...draft, mcp: { servers: { ...draft.mcp.servers, [name]: config } } })
  }

  const removeServer = (name: string) => {
    const { [name]: _removed, ...rest } = draft.mcp.servers
    setDraft({ ...draft, mcp: { servers: rest } })
  }

  const addServer = () => {
    const name = newServer.trim()
    if (name === "" || draft.mcp.servers[name] !== undefined) return
    setDraft({
      ...draft,
      mcp: { servers: { ...draft.mcp.servers, [name]: { transport: "stdio", command: "", args: [], env: {} } } },
    })
    setNewServer("")
    setAddingServer(false)
  }

  const setFolder = (id: string, folder: string) => {
    setDraft({ ...draft, saveFolders: { ...draft.saveFolders, [id]: folder } })
  }

  const modelRef = (providerId: string, modelId: string) => {
    const thinking = draft.defaultModel?.thinking
    return thinking === undefined
      ? { provider: providerId, model: modelId }
      : { provider: providerId, model: modelId, thinking }
  }

  const chooseProvider = (provider: Provider) => {
    const kept =
      draft.defaultModel?.provider === provider.id ? draft.defaultModel.model : provider.models[0]?.id
    if (kept === undefined) return
    setDraft({ ...draft, defaultModel: modelRef(provider.id, kept) })
  }

  /** What a picker may offer: a provider switched off, or a model hidden, is not one of them (§3). */
  const pickable = pickableProviders(providers, draft)

  const chosen = pickable.find((provider) => provider.id === draft.defaultModel?.provider)

  const save = () => {
    onSave(draft)
  }

  return (
    <View flexDirection="column" maxWidth={720} width="100%">
      <Text {...KICKER}>settings</Text>
      <Text fontSize={13} lineHeight="19px" color={palette.muted} marginTop={6} maxWidth={600}>
        {storageMode === "production"
          ? "Production · PostgreSQL. Files autosave here. Mention a file in chat to share it."
          : "Local · SQLite. Choose a path to save a draft to disk. Watched paths follow each channel’s settings."}
      </Text>

      {signedIn}
      <LookSection />
      {debugButton && <DebugSection {...debugButton} />}

      <Section
        kicker="providers and API keys"
        note={storageMode === "production"
          ? "Open an LLM provider to add, replace or remove a workspace key. Saved keys are encrypted in PostgreSQL."
          : "Open an LLM provider to manage its API key in your system keychain."}
        action={<Verb label="open providers" onPress={() => onOpenProviders()} disabled={false} />}
      >
        {providers.length === 0 ? (
          <Text {...EMPTY}>no provider is registered</Text>
        ) : (
          <Card list="providers">
            {providers.map((provider, index) => (
              <ProviderRow
                key={provider.id}
                provider={provider}
                first={index === 0}
                onOpen={() => onOpenProviders(provider.id)}
              />
            ))}
          </Card>
        )}
      </Section>

      <Section kicker="default model" note="A duck with no model of its own falls back to this; empty keeps the app default.">
        <View flexDirection="column" gap={7}>
          <View flexDirection="row" flexWrap="wrap" gap={5}>
            <ChipButton
              label="app default"
              on={draft.defaultModel === undefined}
              onPress={() => setDraft({ ...draft, defaultModel: undefined })}
              disabled={busy}
            />
            {pickable.map((provider) => (
              <ChipButton
                key={provider.id}
                label={provider.name}
                on={draft.defaultModel?.provider === provider.id}
                onPress={() => chooseProvider(provider)}
                disabled={busy}
              />
            ))}
          </View>

          {chosen === undefined ? null : (
            <View flexDirection="row" flexWrap="wrap" gap={5}>
              {chosen.models.map((model) => (
                <ChipButton
                  key={model.id}
                  label={model.name}
                  on={
                    draft.defaultModel?.provider === chosen.id &&
                    draft.defaultModel.model === model.id
                  }
                  onPress={() => setDraft({ ...draft, defaultModel: modelRef(chosen.id, model.id) })}
                  disabled={busy}
                />
              ))}
            </View>
          )}
        </View>
      </Section>

      <Section
        kicker="capability defaults"
        note="New grants start with these settings. Existing ducks keep their own choices."
      >
        <CapabilitySettings scope="defaults" capabilities={capabilities} defaults={draft.capabilityDefaults}
          disabled={busy} onChange={(capabilityDefaults) => setDraft({ ...draft, capabilityDefaults })} />
      </Section>

      {storageMode === "local" && <>
      <Section
        kicker="mcp servers"
        note="Under mcp.servers.<name> in settings.json. A server's client starts when a duck holding its capability needs a tool."
      >
        {Object.entries(draft.mcp.servers).map(([name, config], index) => (
          <View
            key={name}
            flexDirection="column"
            gap={9}
            paddingVertical={11}
            borderTopWidth={index === 0 ? 0 : 1}
            borderTopColor={palette.line}
          >
            <View flexDirection="row" alignItems="center" gap={8}>
              <Text {...MONO} flexShrink={1}>
                {name}
              </Text>
              <View flexDirection="row" alignItems="center" gap={4} marginLeft="auto">
                <ChipButton
                  label="stdio"
                  on={config.transport === "stdio"}
                  onPress={() =>
                    setServer(name, config.transport === "stdio" ? config : { transport: "stdio", command: "", args: [], env: {} })
                  }
                  disabled={busy}
                />
                <ChipButton
                  label="http"
                  on={config.transport === "http"}
                  onPress={() => setServer(name, config.transport === "http" ? config : { transport: "http", url: "" })}
                  disabled={busy}
                />
              </View>
              <View
                {...pressable(() => removeServer(name), `remove the ${name} server`)}
                width={18}
                height={18}
                alignItems="center"
                justifyContent="center"
                borderRadius={5}
                backgroundColor={{ hover: palette.line }}
              >
                <Text fontFamily="mono" fontSize={11} lineHeight="11px" fontWeight="600" color={palette.faint}>
                  ×
                </Text>
              </View>
            </View>

            {config.transport === "stdio" ? (
              <>
                <Field label="command">
                  <TextArea
                    {...FIELD}
                    aria-label={`command for ${name}`}
                    value={config.command}
                    onChangeText={(text) => setServer(name, { ...config, command: text })}
                    rows={1}
                    width="100%"
                    disabled={busy}
                  />
                </Field>
                <Field label="arguments (comma separated)">
                  <TextArea
                    {...FIELD}
                    aria-label={`arguments for ${name}`}
                    value={config.args.join(", ")}
                    onChangeText={(text) =>
                      setServer(name, {
                        ...config,
                        args: text
                          .split(",")
                          .map((part) => part.trim())
                          .filter((part) => part.length > 0),
                      })
                    }
                    rows={1}
                    width="100%"
                    disabled={busy}
                  />
                </Field>
              </>
            ) : (
              <Field label="url">
                <TextArea
                  {...FIELD}
                  aria-label={`url for ${name}`}
                  value={config.url}
                  onChangeText={(text) => setServer(name, { ...config, url: text })}
                  rows={1}
                  width="100%"
                  disabled={busy}
                />
              </Field>
            )}
          </View>
        ))}

        {addingServer ? (
          <View flexDirection="row" alignItems="center" gap={8} marginTop={10}>
            <TextArea
              {...FIELD}
              aria-label="new mcp server name"
              placeholder="server name"
              value={newServer}
              onChangeText={setNewServer}
              rows={1}
              flex={1}
              minWidth={0}
              disabled={busy}
            />
            <PrimaryButton label="add" onPress={addServer} disabled={busy} />
            <Verb
              label="cancel"
              onPress={() => {
                setAddingServer(false)
                setNewServer("")
              }}
              disabled={busy}
            />
          </View>
        ) : (
          <View
            {...pressable(() => setAddingServer(true), "add an mcp server")}
            alignSelf="flex-start"
            marginTop={10}
            borderRadius={5}
            paddingVertical={4}
            paddingHorizontal={5}
            backgroundColor={{ hover: palette.line }}
          >
            <Text {...LINK}>+ server</Text>
          </View>
        )}
      </Section>

      <Section
        kicker="duck files"
        note="Optional. A duck can be written as a YAML file instead of in the interface: every file in these folders is listed in the marketplace, where you add it like any other duck."
      >
        <View flexDirection="row" alignItems="center" gap={8} paddingVertical={8}>
          <Text fontFamily="mono" fontSize={11.5} lineHeight="16px" color={palette.ink} flexShrink={1} wordBreak="break-all">
            {shortPath(definitionFolder ?? "", home) || "the ducks folder in the config folder"}
          </Text>
          <Text {...META}>yours, always read</Text>
        </View>
        {draft.definitionFolders.map((folder, index) => (
          <View
            key={folder}
            flexDirection="row"
            alignItems="center"
            gap={8}
            paddingVertical={8}
            borderTopWidth={1}
            borderTopColor={palette.line}
          >
            <Text fontFamily="mono" fontSize={11.5} lineHeight="16px" color={palette.ink} flexShrink={1} wordBreak="break-all">
              {shortPath(folder, home)}
            </Text>
            <View marginLeft="auto">
              <Verb
                label="remove"
                disabled={busy}
                onPress={() =>
                  setDraft({
                    ...draft,
                    definitionFolders: draft.definitionFolders.filter((_, at) => at !== index),
                  })
                }
              />
            </View>
          </View>
        ))}
        <View flexDirection="row" alignItems="center" gap={8} paddingTop={8}>
          <TextArea
            {...FIELD}
            aria-label="a folder of duck files to add"
            placeholder="another folder, as a full path or ~/…"
            value={newFolder}
            onChangeText={(text) => setNewFolder(text.replace(/\n/g, ""))}
            rows={1}
            flex={1}
            disabled={busy}
          />
          <Verb label="add folder" disabled={busy || newFolder.trim() === ""} onPress={addFolder} />
        </View>
      </Section>

      <Section kicker="save folders" note="Where a save target writes. Empty leaves the folder to the target's own default.">
        {targets.length === 0 ? <Text {...EMPTY}>no save targets registered</Text> : null}
        {targets.map((target, index) => (
          <View
            key={target.id}
            flexDirection="column"
            gap={7}
            paddingVertical={10}
            borderTopWidth={index === 0 ? 0 : 1}
            borderTopColor={palette.line}
          >
            <View flexDirection="row" alignItems="center" gap={8}>
              <Text {...NAME}>{target.name}</Text>
              <Text {...META}>{target.id}</Text>
            </View>
            <Field label="folder">
              <TextArea
                {...FIELD}
                aria-label={`folder for ${target.id}`}
                placeholder="a path, or empty for the target's own"
                value={draft.saveFolders[target.id] ?? ""}
                onChangeText={(text) => setFolder(target.id, text)}
                rows={1}
                width="100%"
                disabled={busy}
              />
            </Field>
          </View>
        ))}
      </Section>
      </>}

      <View
        flexDirection="row"
        alignItems="center"
        gap={10}
        marginTop={22}
        paddingTop={14}
        borderTopWidth={1}
        borderTopColor={palette.line}
      >
        <PrimaryButton label="save" onPress={save} disabled={busy} />
        <Verb label="reload" onPress={onLoad} disabled={busy} />
      </View>
    </View>
  )
}
