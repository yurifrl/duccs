import { expect, test } from "bun:test"
import { LSPClient } from "@codemirror/lsp-client"
import { ProjectWorkspace } from "./language"
import { uri } from "./browser/project"

test("CodeMirror owns synchronization of selected documents without an editor mount", () => {
  const client = new LSPClient()
  const workspace = new ProjectWorkspace(client, {
    id: "overlay", language: "cpp", entry: "main.cpp", files: [
      { path: "main.cpp", content: "int main() {}" }, { path: "record.hpp", content: "int len;" },
    ],
  })
  client.workspace = workspace
  const header = uri("record.hpp")
  const previous = workspace.getFile(header)?.doc
  const current = workspace.replace(header, "short len;")
  expect(previous?.toString()).toBe("int len;")
  expect(current.version).toBe(2)
  expect(current.doc.toString()).toBe("short len;")
  expect(workspace.replace(header, "short len;").version).toBe(2)
  expect(workspace.getFile(uri("main.cpp"))?.version).toBe(1)
  expect(workspace.getFile(header)?.getView()).toBeNull()
  expect(workspace.syncFiles()).toHaveLength(0)
  expect(() => workspace.replace(uri("foreign/file"), "private")).toThrow("outside")
})
