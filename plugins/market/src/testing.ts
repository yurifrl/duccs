import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import {
  pageUrl,
  previewUrl,
  type DuckPort,
  type DuckSpec,
  type MarketEntry,
  type PageServer,
  type PluginPort,
  type ProjectPaths,
  type SkillPort,
  type StatePort,
} from "@duck/contracts"
import type { InstallHost } from "./install"

import type { CatalogSourceOptions } from "./source"

/**
 * The origin the stub's pages answer on: a page's url is absolute, on the port
 * pages live on, so a test reaches what the real host would hand it (§6, §11).
 */
const MOCK_PAGES_ORIGIN = "http://127.0.0.1:9"

/**
 * The trees the market's tests read (§9): a data folder with the shelf it ships, a
 * repository at one commit, and a duck spec. Nothing here writes into an app's own
 * data folder; every folder is a temporary one this helper removes, so a test says
 * what it installed and proves it by reading paths.
 */
export interface Fixtures {
  /** A scratch root, the data folder's layout under it, and a catalog shipped for it. */
  project(entries?: readonly MarketEntry[]): {
    root: string
    paths: ProjectPaths
    options: CatalogSourceOptions
  }
  /** A host that keeps what an install saved, for a source no catalog is built for. */
  host(): { host: InstallHost; savedDucks: DuckSpec[]; state: StatePort }
  /** A repository at the commit its files were written into. */
  repo(files: Record<string, string>): { dir: string; commit: string }
  /** A folder that is not a repository, with the files given. */
  folder(files: Record<string, string>): string
  /** One more commit in a repository `repo` made, so a ref can move under an install. */
  commit(dir: string, files: Record<string, string>): string
  cleanup(): void
}

export function fixtures(): Fixtures {
  const created: string[] = []

  function temp(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), `duck-market-${prefix}-`))
    created.push(dir)
    return dir
  }

  function write(root: string, files: Record<string, string>): void {
    for (const [path, text] of Object.entries(files)) {
      const file = join(root, path)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, text)
    }
  }

  function mockHost(root: string): { host: InstallHost; savedDucks: DuckSpec[]; state: StatePort } {
    const dataDir = join(root, "data")
    const paths: ProjectPaths = {
      dataDir,
      database: join(dataDir, "duck.db"),
      lock: join(dataDir, "duck.lock"),
      skills: join(dataDir, "skills"),
      plugins: join(dataDir, "plugins"),
      ducks: join(dataDir, "ducks"),
      rooms: join(dataDir, "rooms"),
      market: join(dataDir, "market"),
      pub: join(dataDir, "pub"),
      pictures: join(dataDir, "pictures"),
      configDir: dataDir,
      settingsFile: join(dataDir, "settings.json"),
    }
    const stateMap = new Map<string, unknown>()
    const state: StatePort = {
      get: async <T>(key: string) => stateMap.get(key) as T | undefined,
      set: async (key: string, value: unknown) => {
        stateMap.set(key, value)
      },
      delete: async (key: string) => {
        stateMap.delete(key)
      },
      list: async <T>(prefix: string) => {
        const results: { key: string; value: T }[] = []
        for (const [key, value] of stateMap) {
          if (key.startsWith(prefix)) results.push({ key, value: value as T })
        }
        return results.sort((a, b) => a.key.localeCompare(b.key))
      },
    }
    const savedDucks: DuckSpec[] = []
    const ducks: DuckPort = {
      roster: async () => [],
      call: async () => ({ kind: "started" as const, conversationId: "mock", name: "mock-duck" }),
      handOff: async () => ({ kind: "refused" as const, reason: "unused" }),
      explain: async () => {},
      get: async (id: string) => savedDucks.find((d) => d.id === id),
      save: async (spec: DuckSpec) => {
        savedDucks.push(spec)
      },
    }
    const skills: SkillPort = {
      installed: async () => [],
      pathOf: async () => undefined,
      changed: () => {},
    }
    const plugins: PluginPort = {
      load: async (dir: string) => ({
        ok: true as const,
        plugin: {
          id: "mock-plugin",
          dir,
          origin: "installed" as const,
          registers: {
            capabilities: [],
            drivers: [],
            hooks: [],
            marketSources: [],
            providers: [],
            promptSections: [],
            renderers: [],
            tabTypes: [],
            triggers: [],
            saveTargets: [],
            tasks: [],
            tools: [],
          },
        },
      }),
      unload: async () => {},
      list: async () => [],
    }
    const pages: PageServer = {
      file: (pluginId, path) => `/files/${pluginId}/${path}`,
      page: (roomId, surfaceId, version) => pageUrl(MOCK_PAGES_ORIGIN, roomId, surfaceId, version),
      publish: () => {},
      preview: (entryId) => previewUrl(MOCK_PAGES_ORIGIN, entryId),
    }
    return {
      host: { paths, state, ducks, skills, plugins, pages },
      savedDucks,
      state,
    }
  }

  return {
    project(entries = []) {
      const root = temp("project")
      const { host } = mockHost(root)
      return {
        root,
        paths: host.paths,
        options: { host, entries: [...entries], marketDir: host.paths.market },
      }
    },

    host() {
      return mockHost(temp("host"))
    },

    repo(files) {
      const dir = temp("repo")
      write(dir, files)
      run(["init", "-q", "-b", "main"], dir)
      run(["add", "-A"], dir)
      run(
        [
          "-c",
          "user.name=fixture",
          "-c",
          "user.email=fixture@example.com",
          "-c",
          "commit.gpgsign=false",
          "commit",
          "-q",
          "-m",
          "fixture",
        ],
        dir,
      )
      return { dir, commit: run(["rev-parse", "HEAD"], dir) }
    },

    folder(files) {
      const dir = temp("folder")
      write(dir, files)
      return dir
    },

    commit(dir, files) {
      write(dir, files)
      run(["add", "-A"], dir)
      run(
        [
          "-c",
          "user.name=fixture",
          "-c",
          "user.email=fixture@example.com",
          "-c",
          "commit.gpgsign=false",
          "commit",
          "-q",
          "-m",
          "fixture",
        ],
        dir,
      )
      return run(["rev-parse", "HEAD"], dir)
    },

    cleanup() {
      for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true })
    },
  }
}

/** A skill in the Agent Skills format (§7): a header and a body. */
export function skillFiles(name: string): Record<string, string> {
  return {
    "SKILL.md": `---\nname: ${name}\ndescription: answers the ${name} question\n---\n\nRead this, then answer.\n`,
    "reference/notes.md": `# ${name}\n`,
  }
}

/** A duck spec valid against the contract, so an entry can carry one (§3, §9). */
export function duckSpec(id: string, name = id): DuckSpec {
  return {
    id,
    name,
    title: name,
    description: `${name} thinks out loud`,
    color: "#2e6a4e",
    origin: "installed",
    instructions: "Ask one question at a time.",
    blind: false,
    skills: [],
    capabilities: [],
    caresAbout: [],
    routines: [],
    tabs: { names: {} },
    limits: {
      maxTurns: 4,
      duckCallDepth: 0,
      turnTimeoutMs: 60_000,
      budgetUsd: 0,
      compaction: { reserveTokens: 0, keepRecentTokens: 0 },
    },
  }
}

/** One catalog row, with the fields a test does not care about filled in. */
export function entry(
  row: Pick<MarketEntry, "id" | "kind" | "source"> & Partial<MarketEntry>,
): MarketEntry {
  return {
    name: row.id,
    tagline: "",
    description: "",
    author: "",
    license: "",
    tags: [],
    tier: "community",
    ...row,
  }
}

function run(args: readonly string[], cwd: string): string {
  const result = spawnSync("git", [...args], { cwd, encoding: "utf8" })
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr ?? ""}`)
  return (result.stdout ?? "").trim()
}
