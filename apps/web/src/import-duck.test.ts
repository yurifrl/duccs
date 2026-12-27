import { expect, test } from "bun:test"
import { readDuckFile } from "./import-duck"

test("browser imports native YAML and exported JSON as personal definitions", async () => {
  const yaml = await readDuckFile(new File([
    "kind: duck\nname: Reviewer\ninstructions: |\n  Check this.\ncapabilities: [memory]\n",
  ], "reviewer.duck.yaml"))
  expect(yaml).toMatchObject({
    ok: true,
    spec: { id: "reviewer", name: "Reviewer", origin: "custom", instructions: "Check this.\n", capabilities: [{ id: "memory", config: {} }] },
  })
  if (!yaml.ok) return
  const spec = { ...yaml.spec, origin: "installed", bundled: true }
  const entry = { name: "Reviewer", description: "", tagline: "Checks this", author: "Test", license: "MIT", tags: [] }
  const payload = { spec, version: 12 }
  const exports = [{ spec, entry }, payload, { ok: true, payload }]
  const imports = await Promise.all(exports.map((data) =>
    readDuckFile(new File([JSON.stringify(data)], "another.duck.json")),
  ))
  for (const imported of imports) expect(imported).toEqual(yaml)
})

test("invalid or oversized definitions fail privately and never expand aliases", async () => {
  const files = [
    new File(["secret text"], "invalid.json"),
    new File(["secret text: unfinished"], "missing.yml"),
    new File(["name: &one secret text\ninstructions: *one"], "aliases.yaml"),
    new File(["name: Duck\ninstructions: secret text"], "wrong.txt"),
    new File([JSON.stringify({ name: "Duck", instructions: " ".repeat(1024 * 1024) })], "large.json"),
  ]
  const results = await Promise.all(files.map(readDuckFile))
  for (const result of results) {
    expect(result.ok).toBe(false)
    expect(JSON.stringify(result)).not.toContain("secret text")
  }
})
