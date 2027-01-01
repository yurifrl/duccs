import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterAll, describe, expect, test } from "bun:test"

import { MAX_PATH_CHOICES, type PathChoice, ProjectPathsSchema } from "@duck/contracts"

import { filesCompleteHook } from "./complete"

/** A folder on this disk the hook can read, thrown away when the file's tests are done. */
const ROOT = mkdtempSync(join(tmpdir(), "duck-complete-"))
const DATA = "/Users/you/Library/Application Support/DUCC"

mkdirSync(join(ROOT, "duck"), { recursive: true })
mkdirSync(join(ROOT, "docs"), { recursive: true })
writeFileSync(join(ROOT, "duck", "main.go"), "")
writeFileSync(join(ROOT, "duck", "notes.md"), "")
writeFileSync(join(ROOT, "docs", "catalog.md"), "")
writeFileSync(join(ROOT, "README.md"), "")
writeFileSync(join(ROOT, "duckling.md"), "")
writeFileSync(join(ROOT, ".hidden.md"), "")

const services = {
  paths: ProjectPathsSchema.parse({
    dataDir: DATA,
    database: `${DATA}/duck.sqlite`,
    lock: `${DATA}/duck.lock`,
    skills: `${DATA}/skills`,
    plugins: `${DATA}/plugins`,
    ducks: `${DATA}/ducks`,
    rooms: `${DATA}/rooms`,
    market: `${DATA}/market`,
    pub: `${DATA}/pub`,
    pictures: `${DATA}/pictures`,
    configDir: DATA,
    settingsFile: `${DATA}/settings.json`,
  }),
}

const DRAFT: { choices: PathChoice[] } = { choices: [] }

/** What the hook answered for one typed prefix. */
async function complete(prefix: string): Promise<PathChoice[]> {
  const hook = filesCompleteHook(services)
  const answer = await hook.handler({ prefix }, DRAFT)
  return answer?.choices ?? []
}

afterAll(() => {
  rmSync(ROOT, { recursive: true, force: true })
})

describe("the files completion hook", () => {
  test("offers what the folder holds under the typed name, folders first (§6, §7)", async () => {
    expect(await complete(`${ROOT}/du`)).toEqual([
      { path: `${ROOT}/duck`, kind: "folder" },
      { path: `${ROOT}/duckling.md`, kind: "file" },
    ])
  })

  test("a prefix ending in a slash lists that folder itself (§6)", async () => {
    expect(await complete(`${ROOT}/duck/`)).toEqual([
      { path: `${ROOT}/duck/main.go`, kind: "file" },
      { path: `${ROOT}/duck/notes.md`, kind: "file" },
    ])
  })

  test("a dot-named entry is offered only when the dot is typed (§7)", async () => {
    expect((await complete(`${ROOT}/`)).map((choice) => choice.path)).toEqual([
      `${ROOT}/docs`,
      `${ROOT}/duck`,
      `${ROOT}/duckling.md`,
      `${ROOT}/README.md`,
    ])
    expect(await complete(`${ROOT}/.h`)).toEqual([{ path: `${ROOT}/.hidden.md`, kind: "file" }])
  })

  test("a relative prefix, or a folder that is not there, offers nothing (§7)", async () => {
    expect(await complete("src/du")).toEqual([])
    expect(await complete(`${ROOT}/nope/deeper`)).toEqual([])
  })

  test("an answer is capped, so one long folder cannot fill the field (§6)", async () => {
    const many = join(ROOT, "many")
    mkdirSync(many, { recursive: true })
    for (let index = 0; index < MAX_PATH_CHOICES + 5; index += 1) {
      writeFileSync(join(many, `file-${String(index).padStart(3, "0")}.md`), "")
    }

    expect(await complete(`${many}/`)).toHaveLength(MAX_PATH_CHOICES)
  })
})
