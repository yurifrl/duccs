import { expect, test } from "bun:test"
import type { SurfaceSite } from "@duck/contracts"
import { htmlView } from "./alternatives"

function summary(source: unknown, site?: SurfaceSite) {
  const rows: string[] = []
  htmlView.visit(source, {
    leaf(_, part) {
      if (part.type !== "text") throw new Error("expected a plain status")
      rows.push(part.text)
    },
    unavailable: () => rows.push("unavailable"),
    layout: () => { throw new Error("no HTML traversal") },
  }, site)
  return rows
}

test("published files never enter the summary", () => {
  expect(summary({ "index.html": "<script>throw new Error('private')</script>" }))
    .toEqual(["Published HTML page · browser required"])
  expect(summary({ "other.html": "private" })).toEqual(["unavailable"])
})

test("external frames expose only a matching HTTP(S) origin", () => {
  const allow = "https://example.org"
  expect(summary(null, { url: "https://name:private@example.org/page?ticket=secret#key", allow }))
    .toEqual(["External page · https://example.org"])
  for (const url of ["oops", "https://other.org", "file:///private", "javascript:alert(0)"]) {
    expect(summary(null, { url, allow })).toEqual(["unavailable"])
  }
})
