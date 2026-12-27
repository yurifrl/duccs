import { type DocumentEnvelope, type Settings, SettingsSchema } from "@duck/contracts"
import { emptySettings, readSettingsFile, writeSettingsFile } from "@duck/contracts/settings-file"
import type { DocumentStore } from "./documents"

const key = { kind: "settings", id: "settings" } as const

/** Local settings can also be edited by hand. On a server the document is authoritative. */
export function openSettings(documents: DocumentStore, file?: string) {
  function current(doc?: DocumentEnvelope): Settings {
    if (file) return readSettingsFile(file)
    return doc ? SettingsSchema.parse(doc.body) : emptySettings()
  }

  return {
    read: async () => current(await documents.read(key.kind, key.id)),
    // A partial update compares its revision inside the same reservation as the write.
    update(change: (previous: Settings) => Settings) {
      return documents.mutate([key], ([doc]) => {
        const body = change(current(doc))
        if (file) writeSettingsFile(file, body)
        return { unit: { documents: [{ ...key, body }] }, result: undefined }
      })
    },
  }
}

export type SettingsStore = ReturnType<typeof openSettings>
