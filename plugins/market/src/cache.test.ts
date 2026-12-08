import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { MarketEntrySource } from "@duck/contracts"

import { fetchTree } from "./cache"

/** Runs git for the fixture only; the product's own call is what the test watches. */
function git(cwd: string, args: readonly string[]): void {
  const result = spawnSync("git", [...args], { cwd, encoding: "utf8" })
  if (result.status !== 0) throw new Error(`fixture git ${args[0]} failed: ${result.stderr}`)
}

/** One source as the catalog pins it, cloned out of a repository a test just made. */
function origin(root: string): string {
  const repo = join(root, "origin")
  mkdirSync(repo)
  git(repo, ["init", "--quiet", "--initial-branch", "main"])
  writeFileSync(join(repo, "ENTRY.md"), "the entry\n")
  git(repo, ["add", "-A"])
  git(repo, ["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-qm", "one"])
  return repo
}

describe("the market fetch", () => {
  test("checks out the pinned ref and answers the commit it resolved to", async () => {
    const root = mkdtempSync(join(tmpdir(), "duck-market-"))
    try {
      const source: MarketEntrySource = { git: origin(root), ref: "main" }
      const market = join(root, "market")

      const tree = await fetchTree(source, market)

      expect(tree.commit).toMatch(/^[0-9a-f]{40}$/)
      // The ref was checked out, not just cloned: the tree holds what main holds.
      expect(readFileSync(join(tree.root, "ENTRY.md"), "utf8")).toBe("the entry\n")

      // A second fetch of the same pair is the same hit, from the stamp.
      const again = await fetchTree(source, market)
      expect(again).toEqual(tree)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a clone leaves the process free while git runs", async () => {
    const root = mkdtempSync(join(tmpdir(), "duck-market-"))
    try {
      const source: MarketEntrySource = { git: origin(root), ref: "main" }
      // One turn of the loop, queued before the fetch: a blocked process reaches it only after
      // git is done, so a tick here is the proof the clone did not stop the core (§9).
      let ticked = false
      const turn = setImmediate(() => {
        ticked = true
      })
      try {
        await fetchTree(source, join(root, "market"))
        expect(ticked).toBe(true)
      } finally {
        clearImmediate(turn)
      }
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("reports git's own reason when the address does not answer", async () => {
    const root = mkdtempSync(join(tmpdir(), "duck-market-"))
    try {
      const missing: MarketEntrySource = { git: "file:///no-such-duck-source/x.git", ref: "main" }

      await expect(fetchTree(missing, join(root, "market"))).rejects.toThrow(/git clone failed/)
      expect(existsSync(join(root, "market"))).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
