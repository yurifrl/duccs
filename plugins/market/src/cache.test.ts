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

/**
 * A `git` first on `PATH` that hangs on `checkout`: the clone is the real one, and the
 * call after it starts a helper that holds the pipes open and never answers (§9).
 */
function stallingCheckout(root: string, marker: string): string {
  const real = Bun.which("git")
  if (real === null) throw new Error("the fixture needs git on PATH")
  const bin = join(root, "bin")
  mkdirSync(bin)
  writeFileSync(
    join(bin, "git"),
    [
      "#!/bin/sh",
      'if [ "$1" = "checkout" ]; then',
      "  sleep 300 &",
      `  echo $! > "${marker}"`,
      "  sleep 300",
      "fi",
      `exec "${real}" "$@"`,
      "",
    ].join("\n"),
    { mode: 0o755 },
  )
  return bin
}

/**
 * Whether a process is gone, polled a little: a kill is a signal the kernel takes, not a
 * handshake, and the pid is the only handle the test has on the helper. The wait is real
 * because process death is real; a driven clock cannot stand in for it (§9).
 */
async function gone(pid: number): Promise<boolean> {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    try {
      process.kill(pid, 0)
    } catch {
      return true
    }
    const pause = Promise.withResolvers<void>()
    setTimeout(pause.resolve, 10)
    await pause.promise
  }
  return false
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

  test("a git call that stops answering is killed at the limit, helper and all", async () => {
    const root = mkdtempSync(join(tmpdir(), "duck-market-"))
    const path = process.env.PATH
    try {
      const marker = join(root, "helper.pid")
      const source: MarketEntrySource = { git: origin(root), ref: "main" }
      process.env.PATH = `${stallingCheckout(root, marker)}:${path ?? ""}`
      // A bounded wait around the fetch, so a fetch that never settles fails here rather
      // than at the test runner's own deadline. The wait is real because the limit it
      // guards is real time; a driven clock would never reach it (§9).
      const bounded = Promise.withResolvers<Error>()
      const deadline = setTimeout(() => bounded.resolve(new Error("the fetch never settled")), 5_000)
      const outcome = await Promise.race([
        fetchTree(source, join(root, "market"), { timeoutMs: 1_000 }).then(
          () => new Error("the fetch answered"),
          (error: Error) => error,
        ),
        bounded.promise,
      ])
      clearTimeout(deadline)
      expect(outcome.message).toMatch(/git checkout failed: no answer within 1000 ms/)

      // The helper the stalled git started is in the group the limit killed, so
      // nothing outlives the fetch holding its pipes (§9).
      expect(await gone(Number(readFileSync(marker, "utf8").trim()))).toBe(true)
    } finally {
      if (path === undefined) delete process.env.PATH
      else process.env.PATH = path
      rmSync(root, { recursive: true, force: true })
    }
  })
})
