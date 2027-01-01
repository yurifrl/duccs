import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import {
  CustomAgentSchema,
  hiddenIdsAfter,
  pickableProviders,
  type Provider,
  type ProviderCatalog,
  type ProviderSourceInfo,
  type Settings,
} from "@duck/contracts"
import { act, type ReactNode } from "react"
import { renderToString } from "react-dom/server"

import { UiProvider } from "../provider"
import { CustomAgentDialog, joinArguments, splitArguments } from "./CustomAgentDialog"
import { DuckSheet, type DuckDraft, type DuckSheetProps } from "./DuckSheet"
import { ProvidersPane, type ProvidersPaneProps } from "./ProvidersPane"

function render(node: ReactNode): string {
  return renderToString(<UiProvider>{node}</UiProvider>)
}

const CLAUDE: Provider = {
  id: "claude",
  name: "Claude",
  driver: "claude-agent",
  status: { state: "connected", line: "signed in on this machine" },
  models: [
    { id: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
    { id: "claude-opus-5-5", name: "Claude Opus 5.5" },
  ],
  version: { version: "0.84.0", installedBy: "you", available: "0.90.0" },
}

const GROK: Provider = {
  id: "grok",
  name: "Grok",
  driver: "engine",
  status: { state: "not-downloaded", line: "not installed on this computer" },
  models: [],
}

const SETTINGS: Settings = {
  providers: {},
  capabilityDefaults: {},
  mcp: { servers: {} },
  saveFolders: {},
  definitionFolders: [],
  customAgents: [],
  localDetection: true,
}

function catalogOf(providers: readonly Provider[], sources: readonly ProviderSourceInfo[]): ProviderCatalog {
  return { providers: [...providers], sources: [...sources], keyStoreAvailable: true }
}

function paneProps(catalog: ProviderCatalog, overrides: Partial<ProvidersPaneProps> = {}): ProvidersPaneProps {
  return {
    catalog,
    settings: SETTINGS,
    found: [],
    duckModels: [],
    open: undefined,
    busy: false,
    onOpen: () => {},
    onScan: () => {},
    onRestart: () => {},
    onCheckUpdate: () => {},
    onRegistrySearch: () => Promise.resolve([]),
    onRegistryInstall: () => {},
    onRegistryRemove: () => {},
    onEntry: () => {},
    onLocalDetection: () => {},
    onDefaultModel: () => {},
    onAddAgent: () => {},
    onEditAgent: () => {},
    onDeleteAgent: () => {},
    onKey: () => Promise.resolve(true),
    ...overrides,
  }
}

describe("providers list", () => {
  test("groups a provider by its status and badges the one with an update", () => {
    const catalog = catalogOf(
      [CLAUDE, GROK],
      [{ id: "claude", providers: ["claude"], verbs: ["checkUpdate"] }],
    )
    const html = render(<ProvidersPane {...paneProps(catalog)} />)

    expect(html).toContain("connected providers")
    expect(html).toContain("other providers")
    // The status pill on a page and the badge on a row say the same thing in different words.
    expect(html).toContain("Update available")
    expect(html).toContain("not installed on this computer")
  })

  test("draws no block whose verb no source carries", () => {
    const catalog = catalogOf([CLAUDE], [{ id: "claude", providers: ["claude"], verbs: [] }])
    const html = render(<ProvidersPane {...paneProps(catalog)} />)

    expect(html).not.toContain("found on this computer")
    expect(html).not.toContain("acp registry")
    expect(html).not.toContain("custom agents")
    expect(html).not.toContain("local detection")
    expect(html).not.toContain("update all")
  })

  test("draws the blocks a source's verbs bring", () => {
    const catalog = catalogOf(
      [CLAUDE],
      [{ id: "acp", providers: ["claude"], verbs: ["scan", "registry", "restart"] }],
    )
    const html = render(<ProvidersPane {...paneProps(catalog)} />)

    expect(html).toContain("found on this computer")
    expect(html).toContain("acp registry")
    expect(html).toContain("custom agents")
    expect(html).toContain("local detection")
    expect(html).toContain("restart agents")
  })
})

describe("provider page", () => {
  test("counts the models a picker shows and names the ones it hides", () => {
    const catalog = catalogOf([CLAUDE], [{ id: "claude", providers: ["claude"], verbs: [] }])
    const settings: Settings = {
      ...SETTINGS,
      providers: { claude: { hiddenModels: ["claude-opus-5-5"] } },
    }
    const html = render(<ProvidersPane {...paneProps(catalog, { settings, open: "claude" })} />)

    expect(html).toContain("1 of 2 models show in the model picker.")
    expect(html).toContain("Hide all")
    expect(html).toContain("Connected")
  })
})

describe("hidden models", () => {
  test("hiding adds an id and showing takes it out, without repeats", () => {
    expect(hiddenIdsAfter([], ["a", "b"], true)).toEqual(["a", "b"])
    expect(hiddenIdsAfter(["a", "b"], ["a"], false)).toEqual(["b"])
    expect(hiddenIdsAfter(["a"], ["a", "b"], true)).toEqual(["a", "b"])
  })

  test("the picker leaves out a provider that is off and the models it hides", () => {
    const settings: Settings = {
      ...SETTINGS,
      providers: {
        claude: { hiddenModels: ["claude-opus-5-5"] },
        grok: { enabled: false },
      },
    }

    const [shown] = pickableProviders([CLAUDE, GROK], settings)

    expect(shown?.id).toBe("claude")
    expect(shown?.models.map((model) => model.id)).toEqual(["claude-haiku-5-5"])
  })
})

describe("custom agent dialog", () => {
  test("an id is lowercase letters, numbers or hyphens", () => {
    expect(CustomAgentSchema.safeParse({ id: "omp-2", name: "OhMyPi", command: "/bin/omp" }).success).toBe(
      true,
    )
    expect(CustomAgentSchema.safeParse({ id: "OMP_2", name: "OhMyPi", command: "/bin/omp" }).success).toBe(
      false,
    )
  })

  test("arguments split on spaces and keep quoted runs whole", () => {
    expect(splitArguments('acp --cwd "/tmp/a b" --flag')).toEqual(["acp", "--cwd", "/tmp/a b", "--flag"])
    expect(joinArguments(["acp", "/tmp/a b"])).toBe('acp "/tmp/a b"')
  })

  test("the dialog says what it wants and refuses a half-filled agent", () => {
    const html = render(<CustomAgentDialog busy={false} onSubmit={() => {}} onCancel={() => {}} />)

    expect(html).toContain("Custom ACP agent")
    expect(html).toContain("Any agent that speaks the Agent Client Protocol.")
    expect(html).toContain("Lowercase letters, numbers, or hyphens. You cannot change it later.")
    expect(html).toContain("a name, an id, and a command are needed")
  })
})

describe("duck sheet model row", () => {
  function sheetProps(providers: readonly Provider[]): DuckSheetProps {
    const draft: DuckDraft = {
      id: "duck-a",
      name: "Scout",
      title: "reads first",
      description: "",
      color: "duck",
      origin: "custom",
      driver: undefined,
      instructions: "",
      replyStyle: "",
      blind: false,
      model: { provider: "claude", model: "claude-haiku-5-5", thinking: "high" },
      skills: [],
      capabilities: [],
      legacyTabs: { names: {} },
      caresAbout: [],
      wakesOnDucks: false,
      wakesDucks: false,
      routines: [],
      limits: {
        maxTurns: 8,
        duckCallDepth: 1,
        turnTimeoutMs: 60_000,
        budgetUsd: 1,
        compaction: { reserveTokens: 20_000, keepRecentTokens: 40_000 },
      },
    }
    return {
      draft,
      capabilities: [],
      skills: [],
      providers,
      capabilityDefaults: {},
      versions: [],
      memories: [],
      onMemories: () => {},
      busy: false,
      onChange: () => {},
      onSave: () => {},
      onCancel: () => {},
      onExport: () => {},
      onRollback: () => {},
    }
  }

  test("reads as the model's name and its thinking level, not as ids", () => {
    const html = render(<DuckSheet {...sheetProps([CLAUDE])} />)

    expect(html).toContain("Claude Haiku 5.5 · High")
    expect(html).not.toContain("claude-haiku-5-5")
  })
})

describe("a provider's key", () => {
  /** The engine's own provider: it always reports a key, saved or not, so its page can save one. */
  const OPENROUTER: Provider = {
    id: "openrouter",
    name: "OpenRouter",
    driver: "engine",
    status: { state: "connected", line: "2 models" },
    models: [{ id: "qwen-3", name: "Qwen 3" }],
    key: { saved: false },
  }

  test("the provider row shows one model count and the source of the active key", () => {
    const provider = { ...OPENROUTER, key: { saved: false, source: "OPENROUTER_API_KEY" } }
    const catalog = catalogOf([provider], [{ id: "engine", providers: ["openrouter"], verbs: [] }])
    const html = render(<ProvidersPane {...paneProps(catalog)} />)
    expect(html.match(/2 models/g)).toHaveLength(1)
    expect(html).toContain("Environment key")
  })

  test("says a saved key is saved and offers to remove it", () => {
    const provider = { ...OPENROUTER, key: { saved: true } }
    const catalog = catalogOf([provider], [{ id: "engine", providers: ["openrouter"], verbs: [] }])
    const html = render(<ProvidersPane {...paneProps(catalog, { open: "openrouter" })} />)

    expect(html).toContain("Key saved")
    expect(html).toContain("remove key")
    expect(html).toContain("replace key")
  })

  test("draws the key as dots, with an eye that shows it", () => {
    const catalog = catalogOf([OPENROUTER], [{ id: "engine", providers: ["openrouter"], verbs: [] }])
    const html = render(<ProvidersPane {...paneProps(catalog, { open: "openrouter" })} />)

    expect(html).toContain('type="password"')
    expect(html).toContain('aria-label="show the key"')
  })

  test("names the variable a key came from and still lets one be saved over it", () => {
    const provider = { ...OPENROUTER, key: { saved: false, source: "OPENROUTER_API_KEY" } }
    const catalog = catalogOf([provider], [{ id: "engine", providers: ["openrouter"], verbs: [] }])
    const html = render(<ProvidersPane {...paneProps(catalog, { open: "openrouter" })} />)

    expect(html).toContain("Using OPENROUTER_API_KEY")
    expect(html).toContain("save key")
    expect(html).not.toContain("remove key")
  })

  test("production provides a masked paste box and file picker without a plaintext environment editor", () => {
    const catalog = catalogOf([OPENROUTER], [{ id: "engine", providers: ["openrouter"], verbs: [] }])
    const options = { open: "openrouter", storageMode: "production" as const }
    const html = render(<ProvidersPane {...paneProps(catalog, options)} />)
    expect(html).toContain("Encrypted in PostgreSQL")
    expect(html).toContain("Configured")
    expect(html).toContain('type="password"')
    expect(html).toContain('type="file"')
    expect(html).not.toContain("add variable")
    const locked = render(<ProvidersPane {...paneProps({ ...catalog, keyStoreAvailable: false }, options)} />)
    expect(locked).toContain("DUCC_SECRETS_KEY")
    expect(locked).not.toContain("save key")
    expect(locked).not.toContain("keychain unavailable")
  })

  test("says the keychain is unavailable instead of drawing an input that cannot work", () => {
    const catalog = {
      ...catalogOf([OPENROUTER], [{ id: "engine", providers: ["openrouter"], verbs: [] }]),
      keyStoreAvailable: false,
    }
    const html = render(<ProvidersPane {...paneProps(catalog, { open: "openrouter" })} />)

    expect(html).toContain("keychain unavailable")
    expect(html).toContain("from the environment only")
    expect(html).not.toContain("save key")
  })

  test("draws no key section on a page whose provider reports no key", () => {
    const catalog = catalogOf([CLAUDE], [{ id: "claude", providers: ["claude"], verbs: [] }])
    const html = render(<ProvidersPane {...paneProps(catalog, { open: "claude" })} />)
    const noStore = { ...catalog, keyStoreAvailable: false }
    const bare = render(<ProvidersPane {...paneProps(noStore, { open: "claude" })} />)

    // The page drew, and says nothing about a key: a provider that reports none takes none.
    expect(html).toContain("signed in on this machine")
    expect(html).not.toContain("save key")
    expect(bare).not.toContain("keychain unavailable")
  })

  test("draws the key straight under the provider's name, above its runtime and its models", () => {
    const provider: Provider = {
      ...OPENROUTER,
      version: { version: "1.0.0", installedBy: "you" },
    }
    const catalog = catalogOf([provider], [{ id: "engine", providers: ["openrouter"], verbs: [] }])
    const html = render(<ProvidersPane {...paneProps(catalog, { open: "openrouter" })} />)

    const key = html.indexOf("Stored in your system keychain")
    const runtime = html.indexOf("1.0.0")
    const models = html.indexOf("models show in the model picker")

    expect(key).toBeGreaterThan(-1)
    expect(key).toBeLessThan(runtime)
    expect(runtime).toBeLessThan(models)
  })
})

describe("a key typed into the provider page", () => {
  /**
   * The engine's own provider, drawn in a real document so the box and its button can be used: the
   * saved key is what the page shows, so a press that lands is a press whose box can be cleared.
   */
  const OPENROUTER: Provider = {
    id: "openrouter",
    name: "OpenRouter",
    driver: "engine",
    status: { state: "connected", line: "2 models" },
    models: [{ id: "qwen-3", name: "Qwen 3" }],
    key: { saved: false },
  }

  let unregister: () => Promise<void>

  beforeAll(async () => {
    // Registered before `react-dom/client`, which reads the document once when it loads.
    const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
    await GlobalRegistrator.register()
    unregister = () => GlobalRegistrator.unregister()
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
  })

  afterAll(async () => {
    await unregister()
  })

  /** The page with the provider open, mounted under the theme every other view draws with. */
  async function mount(
    onKey: ProvidersPaneProps["onKey"],
  ): Promise<{ container: HTMLElement; close: () => Promise<void> }> {
    // Static import cannot work: this module is read at load, before the document exists.
    const { createRoot } = await import("react-dom/client")
    const catalog = catalogOf([OPENROUTER], [{ id: "engine", providers: ["openrouter"], verbs: [] }])
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <UiProvider>
          <ProvidersPane {...paneProps(catalog, { open: "openrouter", onKey })} />
        </UiProvider>,
      )
    })
    return {
      container,
      close: async () => {
        await act(async () => root.unmount())
        container.remove()
      },
    }
  }

  /** Pastes into the key box the way a person does: the text lands through an input event. */
  async function paste(container: HTMLElement, value: string): Promise<HTMLInputElement> {
    const input = container.querySelector<HTMLInputElement>('input[aria-label="key"]')
    if (input === null) throw new Error("the page drew no key box")
    const write = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
    await act(async () => {
      write?.call(input, value)
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
    return input
  }

  /** Presses a control the page drew, and lets the save it started come back. */
  async function press(container: HTMLElement, label: string): Promise<void> {
    const control = container.querySelector<HTMLElement>(`[role="button"][aria-label="${label}"]`)
    if (control === null) throw new Error(`the page drew no "${label}"`)
    await act(async () => {
      control.click()
      await Promise.resolve()
    })
  }

  test("keeps what was typed when the store refuses the save (§11)", async () => {
    const page = await mount(async () => false)
    try {
      const box = await paste(page.container, "sk-refused")
      await press(page.container, "save key")

      // The key is not stored, so it is still only in the box: clearing it would lose it.
      expect(box.value).toBe("sk-refused")
    } finally {
      await page.close()
    }
  })

  test("clears the box once the key landed, because the saved key is what the page shows (§11)", async () => {
    const page = await mount(async () => true)
    try {
      const box = await paste(page.container, "sk-saved")
      await press(page.container, "save key")

      expect(box.value).toBe("")
    } finally {
      await page.close()
    }
  })
})
