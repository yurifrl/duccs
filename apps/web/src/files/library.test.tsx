import { expect, test } from "bun:test"
import { act } from "react"
import { type LibraryFile } from "@duck/contracts"
import type { RequestFn } from "@duck/ui"

const file: LibraryFile = { id: crypto.randomUUID(), name: "main.c", roomIds: ["channel"], version: 3 }

async function windowFor(mode: "local" | "production", initial: LibraryFile[]) {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  const previous = Reflect.get(globalThis, "IS_REACT_ACT_ENVIRONMENT")
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
  const { createRoot } = await import("react-dom/client")
  const { UiProvider } = await import("@duck/ui")
  const { default: FileEditor } = await import("./FileEditor")
  const { useFiles } = await import("./use-files")
  const { useWorkspaces } = await import("./use-workspaces")
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  const calls: unknown[] = []
  const request = (async (name: string, payload: object) => {
    calls.push([name, payload])
    if (name === "library.create" || name === "library.link") return { ok: true, payload: file }
    if (name === "library.read") return { ok: true, payload: { ...file, text: "int main() {}" } }
    if (name === "library.delete") return { ok: true, payload: null }
    throw new Error("Unexpected operation " + name)
  }) as RequestFn
  function Host({ library }: { library: LibraryFile[] }) {
    const files = useFiles(request, "channel", true, mode, library)
    const spaces = useWorkspaces([], "channel", request, () => {}, files.open)
    return (
      <UiProvider>
        <FileEditor files={files} spaces={spaces} treeCollapsed={false} onTreeCollapsed={() => {}}
          entries={[]} revision="" onRemove={() => {}} refresh={() => {}} ask={() => {}} ducks={[]} />
      </UiProvider>
    )
  }
  async function show(library: LibraryFile[]) {
    await act(async () => root.render(<Host library={library} />))
  }
  async function click(label: string) {
    const button = [...container.querySelectorAll("button")].find((button) =>
      (button.getAttribute("aria-label") ?? button.textContent?.trim()) === label)
    if (!button) throw new Error("Missing button " + label + " in " + container.textContent)
    await act(async () => button.click())
  }
  async function close() {
    await act(async () => root.unmount())
    container.remove()
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", previous)
    await GlobalRegistrator.unregister()
  }
  await show(initial)
  return { calls, click, close, container, show }
}

test("production Files offers a library with explicit linking and deletion, without disk or watch controls", async () => {
  const orphan = { ...file, roomIds: [], version: 2 }
  const { calls, click, close, container, show } = await windowFor("production", [orphan])
  try {
    expect(container.querySelector('[aria-label="New file"]')).not.toBeNull()
    expect(container.querySelector('[aria-label="Add workspace"], [aria-label="Add file"], .watch-file')).toBeNull()
    await click("Library 1")
    expect(calls).toEqual([])
    await click("Link main.c")
    await show([file])
    expect(calls.slice(0, 2)).toEqual([
      ["library.link", { id: file.id, roomId: "channel", expectedVersion: 2, attached: true }],
      ["library.read", { id: file.id, roomId: "channel" }],
    ])
    expect(container.textContent).toContain("Autosaved")
    expect(container.textContent).not.toContain("Save as")
    expect(container.querySelector(".watch-file")).toBeNull()
    await click("Actions for main.c")
    await click("Delete from library…")
    await click("Cancel")
    expect(calls.some((entry) => Array.isArray(entry) && entry[0] === "library.delete")).toBe(false)
    await click("Actions for main.c")
    await click("Delete from library…")
    await click("Delete file")
    await show([])
    expect(calls.at(-1)).toEqual(["library.delete", { id: file.id, expectedVersion: 3 }])
    expect(container.querySelector('[aria-label="File contents"]')).toBeNull()
  } finally {
    await close()
  }
})

test("local Files creates a library draft with no workspace and asks for a destination on Save", async () => {
  const { calls, click, close, container, show } = await windowFor("local", [])
  try {
    await click("New file")
    const name = container.querySelector<HTMLInputElement>('[aria-label="File name"]')!
    name.value = file.name
    await click("Create")
    await show([file])
    expect(calls.at(0)).toEqual(["library.create", { roomId: "channel", name: file.name }])
    await act(async () => {
      container.querySelector(".files-pane")!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "s", metaKey: true, bubbles: true }))
    })
    expect(container.querySelector('dialog[aria-label="Save to disk"]')?.textContent).toContain("Add workspace")
    await click("Cancel")
    expect(container.querySelector('[aria-label="File contents"]')).not.toBeNull()
    expect(calls.every((entry) => Array.isArray(entry) && entry[0].startsWith("library."))).toBe(true)
  } finally {
    await close()
  }
})
