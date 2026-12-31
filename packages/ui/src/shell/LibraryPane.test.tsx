import { expect, test } from "bun:test"
import { renderToString } from "react-dom/server"

import { UiProvider } from "../provider"
import { LibraryPane, type LibraryPaneProps } from "./LibraryPane"

const props: LibraryPaneProps = {
  ducks: [
    { id: "review", name: "Review Duck", tint: "duck", title: "reviewer", description: "Checks each change.", bundled: true },
    { id: "custom", name: "My Notes", tint: "can", title: "keeps notes", description: "" },
  ],
  onOpenDuck: () => {},
  plugins: [],
  skills: [],
  busy: false,
}

test("the library describes real ducks and omits unavailable sections", () => {
  const markup = renderToString(<UiProvider><LibraryPane {...props} /></UiProvider>)
  expect(markup).toContain('aria-label="Built-in ducks"')
  expect(markup).toContain('aria-label="My ducks"')
  expect(markup).toContain('aria-label="View Review Duck"')
  expect(markup).toContain("Checks each change.")
  expect(markup).toContain("keeps notes")
  expect(markup).not.toContain("no plugins installed")
  expect(markup).not.toContain("installed skills")
})

test("local skills and plugins retain their entries and skill creation", () => {
  const markup = renderToString(
    <UiProvider>
      <LibraryPane
        {...props}
        skills={[{ name: "Proofread", description: "Review wording", path: "proofread", installedAt: 1 }]}
        plugins={[{ name: "Guide", id: "guide-plugin", version: "1.2.3", path: "guide", installedAt: 1, enabled: false }]}
        onCreateSkill={() => {}}
      />
    </UiProvider>,
  )
  for (const label of ["Proofread", "Review wording", "new skill", "guide-plugin", "1.2.3", "off"]) {
    expect(markup).toContain(label)
  }
})
