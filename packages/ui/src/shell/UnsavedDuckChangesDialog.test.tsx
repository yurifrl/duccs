import { describe, expect, test } from "bun:test"
import { renderToString } from "react-dom/server"

import { UiProvider } from "../provider"
import { UnsavedDuckChangesDialog } from "./UnsavedDuckChangesDialog"

describe("the unsaved duck changes dialog", () => {
  test("names the decision and offers save, discard, and return to editing", () => {
    const html = renderToString(
      <UiProvider>
        <UnsavedDuckChangesDialog
          canSave
          busy={false}
          onSave={() => {}}
          onDiscard={() => {}}
          onKeepEditing={() => {}}
        />
      </UiProvider>,
    )

    expect(html).toContain('role="dialog"')
    expect(html).toContain('aria-label="save changes before leaving"')
    expect(html).toContain(">save<")
    expect(html).toContain(">don&#x27;t save<")
    expect(html).toContain(">keep editing<")
  })

  test("does not offer an impossible save for an unnamed new duck", () => {
    const html = renderToString(
      <UiProvider>
        <UnsavedDuckChangesDialog
          canSave={false}
          busy={false}
          onSave={() => {}}
          onDiscard={() => {}}
          onKeepEditing={() => {}}
        />
      </UiProvider>,
    )

    const save = html.slice(html.indexOf('aria-label="save"'), html.indexOf('aria-label="save"') + 200)
    expect(save).toContain('aria-disabled="true"')
  })
})
