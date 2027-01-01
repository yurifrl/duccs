import { describe, expect, test } from "bun:test"
import { REPOSITORY } from "../src/distribution"
import { newIssueUrl } from "../src/issue"

describe("the page a report is filed on", () => {
  test("the address carries the title, the markdown and the label of its kind", () => {
    const { url, whole } = newIssueUrl({ kind: "bug", title: "Chat & files", body: "## Steps\n1. open #general" })
    const address = new URL(url)
    expect(whole).toBe(true)
    expect(`${address.origin}${address.pathname}`).toBe(`${REPOSITORY}/issues/new`)
    expect(Object.fromEntries(address.searchParams)).toEqual({
      labels: "bug",
      title: "Chat & files",
      body: "## Steps\n1. open #general",
    })
  })

  test("a request is filed as an enhancement", () => {
    expect(new URL(newIssueUrl({ kind: "feature", title: "t", body: "" }).url).searchParams.get("labels"))
      .toBe("enhancement")
  })

  test("a body too long for an address is left out, and the link says so", () => {
    const { url, whole } = newIssueUrl({ kind: "bug", title: "long", body: "word ".repeat(2000) })
    expect(whole).toBe(false)
    expect(new URL(url).searchParams.has("body")).toBe(false)
    expect(new URL(url).searchParams.get("title")).toBe("long")
  })
})
