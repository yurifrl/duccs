import { expect, test } from "bun:test"
import { mkdtempSync, existsSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { duckForImport, type OperationClient } from "@duck/contracts"
import { emptySettings, writeSettingsFile } from "@duck/contracts/settings-file"
import { duckCommands } from "./ducks"

/** Run each CLI invocation in a fresh process with an isolated install and no inherited session. */
function install() {
  const dir = mkdtempSync(join(tmpdir(), "ducc-cli-"))
  writeSettingsFile(join(dir, "config", "settings.json"), {
    ...emptySettings(), defaultModel: { provider: "fixture", model: "offline" },
  })
  async function run(args: string[], input = "") {
    const child = Bun.spawn([process.execPath, join(import.meta.dir, "index.ts"), ...args], {
      cwd: dir,
      env: { HOME: dir, DUCK_DATA_DIR: dir, PATH: process.env.PATH },
      stdin: "pipe", stdout: "pipe", stderr: "pipe",
    })
    if (input) child.stdin.write(input)
    child.stdin.end()
    const [status, out, error] = await Promise.all([
      child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
    ])
    return { status, out: out.trim(), error: error.trim() }
  }
  async function json(args: string[], input?: string) {
    const { status, out, error } = await run([...args, "--format", "json"], input)
    expect(status, error || out).toBe(0)
    const result = JSON.parse(out)
    expect(result.ok).toBe(true)
    return result.payload
  }
  return { dir, run, json, [Symbol.dispose]: () => rmSync(dir, { recursive: true, force: true }) }
}

test("a native file, an editable get and a stale edit across independent local invocations", async () => {
  using app = install()
  const file = "reviewer.duck.yaml"
  writeFileSync(join(app.dir, file), [
    "kind: duck", "name: Reviewer", "description: Checks examples.", "instructions: Check examples.",
    "market:", "  tags: [code]", "addOnFirstStart: false",
  ].join("\n"))
  const expected = { duckId: "reviewer", version: 1 }
  expect(await app.json(["apply", "-f", file])).toEqual({ ...expected, action: "created" })
  const current = await app.run(["get", "duck", "reviewer"])
  expect(current.status, current.error).toBe(0)
  const first = JSON.parse(current.out)
  expect(first).toMatchObject({
    version: 1, spec: { id: "reviewer", name: "Reviewer", origin: "custom", instructions: "Check examples." },
  })
  expect((await app.json(["get", "ducks"])).ducks).toContainEqual({ id: "reviewer", name: "Reviewer" })
  const description = await app.run(["describe", "duck", "reviewer"])
  expect(description.out).toContain("Checks examples.")
  expect(description.out).toContain("Check examples.")
  const exported = JSON.stringify({ ok: true, payload: first })
  expect(await app.json(["apply", "-f", "-"], exported)).toEqual({ ...expected, action: "unchanged" })

  const edited = JSON.stringify({ ...first, spec: { ...first.spec, instructions: "Check facts." } })
  expect(await app.json(["apply", "-f", "-"], edited)).toEqual({
    duckId: "reviewer", version: 2, action: "configured",
  })
  const stale = await app.run(["apply", "-f", "-", "--format=json"], current.out)
  expect(stale.status).not.toBe(0)
  expect(JSON.parse(stale.out)).toMatchObject({ ok: false, error: { code: "stale" } })
  expect(await app.json(["duck", "get", "reviewer"])).toMatchObject({
    version: 2, spec: { instructions: "Check facts." },
  })
}, 30_000)

test("invalid input and help need no running core or database", async () => {
  using app = install()
  const results = await Promise.all([
    app.run(["apply"]), app.run(["apply", "-f", "-"], "name: NoId\ninstructions: Hi"),
    app.run(["apply", "-f", "-"], "kind: skill\nid: wrong\nname: Wrong\ninstructions: Hi"),
    app.run(["apply", "--json", "{}", "-f", "-"]), app.run(["apply", "-f", "absent.yaml"]),
    app.run(["get", "duck"]), app.run(["get", "ducks", "extra"]), app.run(["describe", "duck"]),
    app.run(["get", "ducks", "-f", "unused"]), app.run(["apply", "-f", "-", "-f", "file"]),
  ])
  for (const result of results) {
    expect(result.status, result.error).toBe(2)
    expect(result.error.length).toBeGreaterThan(0)
  }
  const help = (await app.run(["apply", "--help"])).out
  expect(help).toContain("apply -f")
  expect(help).toContain("DUCC_URL")
  expect(help).toContain("DUCC_TOKEN")
  expect((await app.json(["get", "duck", "--help"]))[0].id).toBe("duck.get")
  expect(existsSync(join(app.dir, "duck.db"))).toBe(false)
}, 15_000)

test("apply never sends a local path, overwrites a bundled duck or retries a conflict", async () => {
  using app = install()
  const file = join(app.dir, "sentinel.yaml")
  writeFileSync(file, "name: Edited\ninstructions: Hello\n")
  const apply = await duckCommands.find(cmd => cmd.operation === "duck.save")!.prepare([], file)
  const spec = duckForImport({ id: "sentinel", name: "Original", instructions: "Hello" })
  const calls: { id: string; input: unknown }[] = []
  let bundled = true
  const client: OperationClient = {
    describe: async () => [], close() {},
    async invoke(id, input) {
      calls.push({ id, input })
      if (id === "duck.get") return {
        ok: true, payload: { spec: bundled ? { ...spec, bundled: true } : spec, version: 7 },
      }
      return { ok: false, error: { code: "stale", message: "Another writer won." } }
    },
  }
  expect((await apply(client)).result).toMatchObject({ ok: false, error: { code: "refused" } })
  expect(calls).toEqual([{ id: "duck.get", input: { duckId: "sentinel" } }])
  calls.length = 0
  bundled = false
  expect((await apply(client)).result).toMatchObject({ ok: false, error: { code: "stale" } })
  expect(calls).toHaveLength(2)
  expect(calls[1]).toMatchObject({ id: "duck.save", input: { expectedVersion: 7, spec: { name: "Edited" } } })
  expect(JSON.stringify(calls)).not.toContain(app.dir)
})
