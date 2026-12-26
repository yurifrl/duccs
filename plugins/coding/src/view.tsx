import type { EditorExtensionView, SettingsView, WorkspaceView } from "@duck/contracts"
import { SchemaForm } from "@duck/ui"

import { Toolbar } from "./controls"
import { codingExtensions } from "./editor"
import { CodingSession } from "./session"
import { installStyles } from "./styles"
import { Debug } from "./views/Debug"
import { Heap } from "./views/Heap"
import { Memory } from "./views/Memory"
import { Output, Problems } from "./views/Problems"
import { ContextConfigSchema, contextFields } from "./settings"

function ContextEditor({ scope, value, errors, onChange }: SettingsView) {
  const parsed = ContextConfigSchema.safeParse(value ?? {})
  return (
    <div className="coding-settings">
      <p>{scope === "grant" ? "This duck" : "A new duck with this grant"} can read a selection only
        when you share it in a question. The selected model receives that text.</p>
      <SchemaForm schema={contextFields} value={parsed.success ? { ...value as object, ...parsed.data } : value}
        errors={errors} onChange={onChange} />
    </div>
  )
}

export const settings = { context: ContextEditor }

export function workspace(host: WorkspaceView) {
  const session = new CodingSession(host)
  installStyles(host.signal)
  return Object.assign(session, { toolbar: () => <Toolbar session={session} /> })
}

export const panels = { problems: Problems, output: Output, debug: Debug, memory: Memory, heap: Heap }
export const editorExtensions = {
  studio: ({ controller }: EditorExtensionView<CodingSession>) => codingExtensions(controller),
}
