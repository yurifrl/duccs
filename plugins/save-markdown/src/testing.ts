import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { MessagePart, ProjectPaths, Surface } from "@duck/contracts"

/**
 * A scratch data folder for one test: the settings file the target reads, the
 * folder a published page copies into, and a notes folder to save into (§10).
 */
export function project(): {
  root: string
  paths: Pick<ProjectPaths, "settingsFile" | "pub">
  notes: string
  cleanup(): void
} {
  const root = mkdtempSync(join(tmpdir(), "duck-save-"))
  const notes = join(root, "notes")
  mkdirSync(notes, { recursive: true })
  const paths = { settingsFile: join(root, "settings.json"), pub: join(root, "pub") }
  writeSettings(paths.settingsFile, { markdown: notes })
  return { root, paths, notes, cleanup: () => rmSync(root, { recursive: true, force: true }) }
}

/** The settings file the app writes, with the fields a save reads (§11). */
export function writeSettings(file: string, saveFolders: Record<string, string>): void {
  writeFileSync(file, JSON.stringify({ saveFolders }, null, 2))
}

/** A message's parts: a text block, a table and a code block, in the order a save keeps (§10). */
export function tableAndCode(): MessagePart[] {
  return [
    { type: "text", text: "Two ways to read it." },
    {
      type: "data-table",
      data: {
        columns: ["file", "why"],
        rows: [
          ["a.ts", "the entry"],
          ["b.ts", "the tests | and more"],
        ],
      },
    },
    {
      type: "data-code",
      data: { lang: "ts", lines: ["export const one = 1", "export const two = 2"] },
    },
  ]
}

/** A markdown surface version, and the bytes the target receives for it (§6, §10). */
export function markdownSurface(
  text: string,
  version = 1,
): { surface: Surface; body: Uint8Array<ArrayBuffer> } {
  return {
    surface: {
      id: "surface-1",
      roomId: "room-1",
      ownerDuckId: "duck-1",
      renderer: "markdown",
      placement: "inline",
      title: "Reading a save",
      version,
      sourceHash: "hash-1",
    },
    body: new Uint8Array(new TextEncoder().encode(text)),
  }
}
