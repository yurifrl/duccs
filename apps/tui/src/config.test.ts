import { expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Preferences } from "./config"
import { defaults } from "./preferences"
import { dimensions, fieldLayout } from "./screen"

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "ducc-tui-prefs-"))
  return { dir, file: join(dir, "config.yaml"), [Symbol.dispose]() { rmSync(dir, { recursive: true, force: true }) } }
}

test("a missing file stays absent until Save, which creates only local preferences", () => {
  using files = fixture()
  const path = join(files.dir, "ducc", "config.yaml")
  const config = new Preferences(path)
  expect(config.current).toEqual(defaults)
  expect(existsSync(path)).toBe(false)
  expect(config.save(defaults)).toBeUndefined()
  expect(Bun.YAML.parse(readFileSync(path, "utf8"))).toEqual({
    tui: { leader: "Ctrl+D", showRooms: true, showContext: true, composerLines: 2 },
  })
  if (process.platform !== "win32") expect(statSync(path).mode & 0o777).toBe(0o600)
  expect(readdirSync(join(files.dir, "ducc"))).toEqual(["config.yaml"])
})

test("partial files use defaults and stale terminals cannot overwrite hand edits", () => {
  using files = fixture()
  const config = new Preferences(files.file)
  writeFileSync(files.file, "tui:\n  showRooms: false\n")
  expect(config.save(defaults)).toContain("changed")
  config.reload()
  expect(config.current).toEqual({ ...defaults, showRooms: false })
  const second = new Preferences(files.file)
  expect(second.save({ ...second.current, composerLines: 6 })).toBeUndefined()
  expect(config.save(defaults)).toContain("changed")
  config.reload()
  expect(config.current).toEqual(second.current)
  const small = dimensions(40, 10, config.current)
  expect(fieldLayout(small).height).toBe(1)
  expect(dimensions(120, 35, config.current)).toMatchObject({ rail: 0, context: 27, composerLines: 6 })
})

test("saving updates only tui and preserves existing YAML comments", () => {
  using files = fixture()
  writeFileSync(files.file, `# shared settings
editor:
  args: ["--wait"] # editor options
tui:
  leader: Ctrl+G # local shortcut
notifications: false
`)
  const config = new Preferences(files.file)
  expect(config.current.leader).toBe("Ctrl+G")
  expect(config.save({ ...config.current, leader: "Ctrl+D" })).toBeUndefined()
  const saved = readFileSync(files.file, "utf8")
  expect(Bun.YAML.parse(saved)).toEqual({ editor: { args: ["--wait"] }, tui: defaults, notifications: false })
  expect(saved).toContain("# shared settings")
  expect(saved).toContain("# editor options")
  expect(saved).toContain("# local shortcut")
})

test("legacy JSON is read only until Save, then YAML takes precedence", () => {
  using files = fixture()
  const legacy = join(files.dir, "tui.json")
  writeFileSync(legacy, '{"leader":"Ctrl+G"}')
  const config = new Preferences(files.file, legacy)
  expect(config.current).toEqual({ ...defaults, leader: "Ctrl+G" })
  expect(existsSync(files.file)).toBe(false)
  const edited = '{"leader":"Ctrl+G","showRooms":false}'
  writeFileSync(legacy, edited)
  expect(config.save(defaults)).toContain("changed")
  expect(existsSync(files.file)).toBe(false)
  config.reload()
  expect(config.current.showRooms).toBe(false)
  const next = { ...config.current, showContext: false }
  expect(config.save(next)).toBeUndefined()
  expect(Bun.YAML.parse(readFileSync(files.file, "utf8"))).toEqual({ tui: next })
  expect(readFileSync(legacy, "utf8")).toBe(edited)
  writeFileSync(legacy, "{}")
  expect(new Preferences(files.file, legacy).current).toEqual(next)
  expect(config.save(defaults)).toBeUndefined()
})

test("bad YAML, unsupported leaders and unknown tui settings preserve the file and last good values", () => {
  using files = fixture()
  writeFileSync(files.file, "tui:\n  leader: Ctrl+G\n")
  const config = new Preferences(files.file)
  for (const invalid of [
    "tui: [", "[]", "null", "tui: []", "tui: null", "tui: {leader: Ctrl+T}",
    "tui: {composerLines: 100}", 'tui: {showRooms: "no"}', "tui: {private: hidden}",
  ]) {
    writeFileSync(files.file, invalid)
    config.reload()
    expect(config.current.leader).toBe("Ctrl+G")
    expect(config.warning).toContain("config.yaml")
    expect(config.warning).not.toContain("hidden")
    expect(config.save(defaults)).toBeTruthy()
    expect(readFileSync(files.file, "utf8")).toBe(invalid)
  }
  expect(new Preferences(files.file).current).toEqual(defaults)
  writeFileSync(files.file, "{}")
  config.reload()
  expect(config.warning).toBe("")
  expect(config.current).toEqual(defaults)
})

test.skipIf(process.platform === "win32")("saving preserves a dotfiles symlink", () => {
  using files = fixture()
  const target = join(files.dir, "dotfile")
  writeFileSync(target, "{}")
  symlinkSync(target, files.file)
  const config = new Preferences(files.file)
  expect(config.save({ ...defaults, showContext: false })).toBeUndefined()
  expect(Bun.YAML.parse(readFileSync(target, "utf8"))).toEqual({ tui: { ...defaults, showContext: false } })
  writeFileSync(target, "{}")
  config.reload()
  expect(config.current.showContext).toBe(true)
})
