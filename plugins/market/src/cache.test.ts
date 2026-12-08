import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { MarketEntrySource } from "@duck/contracts"

import { fetchTree } from "./cache"

const SOURCE: MarketEntrySource = { git: "https://example.invalid/x.git", ref: "main" }

const FAKE_GIT = ["#!/bin/sh", "sleep 0.15", "echo 'no such repository' >&2", "exit 1", ""].join("\n")

/**
 * The market's git runs through `spawnSync` (F14): the clone happens inside the
 * caller's stack, blocking the thread for the clone's whole length, with no
 * timeout and no way to yield.
 *
 * The measurement is real elapsed time on purpose. A fake clock cannot tell a
 * blocking clone from an awaited one — virtual time advances either way — so the
 * only honest evidence is how long the synchronous part of the call holds the
 * caller. Nothing here waits: the fake git's 150 ms is the clone under test, and
 * the assertion reads a clock the runtime already keeps.
 */
describe("the market fetch (F14)", () => {
  test("a clone runs git synchronously, holding the caller for its whole length", async () => {
    const root = mkdtempSync(join(tmpdir(), "duck-market-"))
    const bin = join(root, "bin")
    mkdirSync(bin)
    writeFileSync(join(bin, "git"), FAKE_GIT, { mode: 0o755 })
    const marketDir = join(root, "market")
    const before = process.env.PATH
    process.env.PATH = `${bin}:${before ?? ""}`
    try {
      const startedAt = performance.now()
      const attempt = fetchTree(SOURCE, marketDir)
      const held = performance.now() - startedAt

      // The clone is over before the caller gets its stack back: the call spent
      // the git's whole run inside itself rather than awaiting it.
      expect(held).toBeGreaterThan(100)
      await expect(attempt).rejects.toThrow(/git clone failed: no such repository/)
    } finally {
      process.env.PATH = before
      rmSync(root, { recursive: true, force: true })
    }
  })
})
