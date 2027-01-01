import { expect, test } from "bun:test"
import { libraryPath } from "@duck/contracts"
import { applyChoice, composerKey, composerMenu, fileChoices, hasMessage, thinkingText } from "./composer"

const ducks = [{ id: "syntax-1", name: "Syntax", role: "Explains code" }]
const files = ["/workspace/my shelf.go", "/workspace/test.go"]

test("thinking status keeps turn order even when ducks share a display name", () => {
  const names = Object.freeze(["Syntax", "Atlas", "Syntax", "Loop", "Canvas"])
  expect(thinkingText(names)).toBe("Syntax, Atlas and 3 others are thinking…")
})

test("mentions match names and roles at word boundaries and keep the stable duck id", () => {
  const prefix = "👋\nAsk @ex"
  const text = prefix + "about this"
  const menu = composerMenu(text, prefix.length, ducks, files)!
  expect(menu.items).toEqual(composerMenu("@Sy", 3, ducks, files)!.items)
  expect(applyChoice(text, [], menu, menu.items[0])).toEqual({
    text: "👋\nAsk @Syntax about this", caret: "👋\nAsk @Syntax ".length,
    refs: [{ kind: "duck", id: "syntax-1" }], openFiles: false,
  })
  expect(composerMenu("a@Sy", 4, ducks, files)).toBeUndefined()
})

test("attaching a file replaces only the command up to the cursor", () => {
  const command = "/files my SHELF"
  const text = command + "keep this\nand this"
  const menu = composerMenu(text, command.length, [], files, path => path.split("/").pop()!)!
  expect(menu.items.map(item => item.label)).toEqual(["my shelf.go"])
  const item = menu.items[0]
  const refs = [{ kind: "file" as const, id: files[0] }]
  expect(applyChoice(text, [], menu, item)).toEqual({ text: "keep this\nand this", caret: 0, openFiles: false, refs })
  expect(applyChoice(text, refs, menu, item)).not.toHaveProperty("refs")
  expect(hasMessage("  ", refs)).toBe(true)
  expect(hasMessage("  ", [])).toBe(false)
})

test("the /files shortcut can open the panel while the attachment button only lists files", () => {
  const menu = composerMenu("/fi", 3, [], files)!
  expect(menu.items.slice(1)).toEqual(fileChoices(files))
  expect(applyChoice("/fiText", [], menu, menu.items[0])).toEqual({ text: "Text", caret: 0, openFiles: true })
  // With no files view to open, a bare command still lists what can be attached.
  expect(composerMenu("/fi", 3, [], files, undefined, false)!.items).toEqual(fileChoices(files))
  expect(composerMenu("a\n/fi", 5, [], files)).toBeUndefined()
  expect(composerMenu("/other", 6, [], files)).toBeUndefined()
})

test("menu navigation wraps, Enter accepts before sending, and Shift+Enter remains native", () => {
  expect(composerKey("ArrowUp", false, 0, 3)).toEqual({ move: 2 })
  expect(composerKey("ArrowDown", false, 2, 3)).toEqual({ move: 0 })
  expect(composerKey("Escape", false, 0, 3)).toBe("dismiss")
  expect(composerKey("Enter", false, 0, 3)).toBe("pick")
  expect(composerKey("Enter", true, 0, 3)).toBeUndefined()
  expect(composerKey("Enter", false, 0, 0)).toBe("send")
  expect(composerKey("ArrowDown", false, 0, 0)).toBeUndefined()
})

test("@ mentions offer linked files by name and attach their stable reference", () => {
  const id = libraryPath({ id: "10a1063f-71f2-40fa-9306-7b1b07d6cf13", name: "test.go" })
  const text = "Review @TEST.go"
  const menu = composerMenu(text, text.length, ducks, [...files, id])!
  expect(menu.items.map(item => item.label)).toEqual(["test.go"])
  expect(applyChoice(text, [], menu, menu.items[0])).toMatchObject({
    text: "Review ", refs: [{ kind: "file", id }],
  })
  expect(composerMenu("@10a1", 5, [], [id])!.items).toEqual([])
})
