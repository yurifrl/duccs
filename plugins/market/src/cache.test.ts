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

/** A `git` first on `PATH` that runs `body` and then hands the call to the real git (§9). */
function fakeGit(root: string, body: readonly string[]): string {
  const real = Bun.which("git")
  if (real === null) throw new Error("the fixture needs git on PATH")
  const bin = join(root, "bin")
  mkdirSync(bin)
  writeFileSync(join(bin, "git"), ["#!/bin/sh", ...body, `exec "${real}" "$@"`, ""].join("\n"), {
    mode: 0o755,
  })
  return bin
}

/**
 * A `git` that hangs on `checkout`: the clone is the real one, and the call after it
 * starts a helper that holds the pipes open and never answers. The shell waits on it
 * instead of forking a second sleeper, so the pid in the marker is the only stray (§9).
 */
function stallingCheckout(root: string, marker: string): string {
  return fakeGit(root, [
    'if [ "$1" = "checkout" ]; then',
    "  sleep 300 &",
    `  echo $! > "${marker}"`,
    "  wait",
    "fi",
  ])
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

  test("a git call that stops answering fails at the limit, helper and all", async () => {
    const root = mkdtempSync(join(tmpdir(), "duck-market-"))
    const path = process.env.PATH
    let helper = 0
    try {
      const marker = join(root, "helper.pid")
      const source: MarketEntrySource = { git: origin(root), ref: "main" }
      process.env.PATH = `${stallingCheckout(root, marker)}:${path ?? ""}`
      // A bounded wait around the fetch, so a fetch that never settles fails here rather
      // than at the test runner's own deadline. The wait is real because the limit it
      // guards is real time; a driven clock would never reach it (§9).
      const bounded = Promise.withResolvers<Error>()
      const deadline = setTimeout(
        () => bounded.resolve(new Error("the fetch never settled")),
        15_000,
      )
      const outcome = await Promise.race([
        // One limit covers the clone, the checkout and the rev-parse (§9), so it has to
        // outlast a real clone on a busy machine: a limit a blink above the clone's own
        // cost fires on the clone and never reaches the stall this test is about. The
        // fixture's stall is minutes long, so the limit still lands on it.
        fetchTree(source, join(root, "market"), { timeoutMs: 4_000 }).then(
          () => new Error("the fetch answered"),
          (error: Error) => error,
        ),
        bounded.promise,
      ])
      clearTimeout(deadline)
      expect(outcome.message).toMatch(/git checkout failed: no answer within 4000 ms/)

      // The helper was started before the stall and still holds the pipes the call is read
      // from; the limit settles the wait regardless, because the run kills git and destroys
      // its own streams instead of waiting for a helper that outlives it (§9).
      helper = Number(readFileSync(marker, "utf8").trim())
      expect(helper).toBeGreaterThan(0)
    } finally {
      if (helper > 0) process.kill(helper, "SIGKILL")
      if (path === undefined) delete process.env.PATH
      else process.env.PATH = path
      rmSync(root, { recursive: true, force: true })
    }
  }, 30_000)

  test("git runs in the app's own process group, so a Ctrl-C reaches a clone", async () => {
    const root = mkdtempSync(join(tmpdir(), "duck-market-"))
    const path = process.env.PATH
    try {
      const marker = join(root, "git.pgid")
      const source: MarketEntrySource = { git: origin(root), ref: "main" }
      const spy = fakeGit(root, [`ps -o pgid= -p $$ | tr -d " " > "${marker}"`])
      process.env.PATH = `${spy}:${path ?? ""}`

      await fetchTree(source, join(root, "market"))

      // The shell that execs git speaks for the git the fetch spawned: a child in the app's
      // group carries the app's group id, and one detached into a group of its own carries
      // its own pid — the handle an interrupt no longer reaches, which is the whole point of
      // sharing it (§9).
      const own = spawnSync("ps", ["-o", "pgid=", "-p", String(process.pid)], { encoding: "utf8" })
      expect(readFileSync(marker, "utf8").trim()).toBe(own.stdout.trim())
    } finally {
      if (path === undefined) delete process.env.PATH
      else process.env.PATH = path
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a multibyte reason split across two reads of git's error arrives whole", async () => {
    const root = mkdtempSync(join(tmpdir(), "duck-market-"))
    const path = process.env.PATH
    try {
      const source: MarketEntrySource = { git: origin(root), ref: "main" }
      // The two halves of the é arrive in separate reads, so a decoder that reads each
      // chunk on its own hands the install two broken halves instead of the reason git gave (§9).
      process.env.PATH = `${fakeGit(root, [
        'if [ "$1" = "clone" ]; then',
        "  printf 'no such source: caf\\303' >&2",
        "  sleep 0.2",
        "  printf '\\251\\n' >&2",
        "  exit 1",
        "fi",
      ])}:${path ?? ""}`

      const outcome = await fetchTree(source, join(root, "market")).then(
        () => new Error("the fetch answered"),
        (error: Error) => error,
      )
      expect(outcome.message).toContain("café")
    } finally {
      if (path === undefined) delete process.env.PATH
      else process.env.PATH = path
      rmSync(root, { recursive: true, force: true })
    }
  })
})
