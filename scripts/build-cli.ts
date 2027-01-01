#!/usr/bin/env bun
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { type FeedPart, cliFile, cliKey, hostTarget, targetOf } from "../packages/contracts/src/distribution"
import { readVersion } from "../packages/contracts/src/version"
import { buildBundle, type Program } from "./build-core"

const repo = resolve(import.meta.dir, "..")
const out = resolve(process.env.DUCC_CLI_OUT ?? join(repo, "dist/cli"))

/** What a person installs to use DUCCS without the desktop app: one program that is the
 * command line, the terminal chat, the MCP server and the app in a browser, and the shared
 * core all of them start. It carries the same web release and plugins the desktop app does. */
const DUCC: Program = {
  file: target => `ducc${target.platform === "win32" ? ".exe" : ""}`,
  entry: join(repo, "scripts/ducc.ts"),
}

async function run(command: string[], cwd: string, failure: string) {
  const job = Bun.spawn(command, { cwd, stdin: "ignore", stdout: "ignore", stderr: "inherit" })
  if (await job.exited) throw new Error(failure)
}

if (import.meta.main) {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: { target: { type: "string" }, out: { type: "string" } },
  })
  const target = values.target ? targetOf(values.target) : hostTarget()
  const release = await buildBundle(out, target, DUCC)
  console.log(`Command line release: ${release.dir}`)
  // Where this machine can run what it built, the program is asked which build it is: the
  // one thing every copy has to answer, and the only time it is started before somebody
  // installs it. A build made for another chip is not started here.
  if (target.id === hostTarget().id) {
    const asked = Bun.spawnSync([join(release.dir, DUCC.file(target)), "--version"], { stdout: "pipe", stderr: "pipe" })
    const said = asked.stdout.toString().trim()
    const expected = `DUCCS ${readVersion(release.dir)}`
    if (asked.exitCode !== 0 || said !== expected) {
      throw new Error(`The command line did not say which build it is: expected "${expected}", got "${said}" ${asked.stderr.toString().trim()}`)
    }
    console.log(`It answers: ${said}`)
  }
  if (values.out) {
    // A release publishes the generation as one archive whose only folder is named by the
    // generation, which is where an install keeps it. The signature is what an installed
    // copy checks before it unpacks an update, made with the key the desktop app's are.
    const dest = resolve(values.out)
    const file = cliFile(target)
    const archive = join(dest, file)
    await mkdir(dest, { recursive: true })
    await run(["tar", "-czf", archive, "-C", dirname(release.dir), release.id], repo, `Could not pack ${file}`)
    await run(
      [process.execPath, "run", "tauri", "signer", "sign", archive], join(repo, "apps/desktop"),
      `Could not sign ${file}. Is TAURI_SIGNING_PRIVATE_KEY set?`,
    )
    const signature = (await readFile(archive + ".sig", "utf8")).trim()
    await rm(archive + ".sig")
    const part: FeedPart = { [cliKey(target)]: { file, signature } }
    await writeFile(join(dest, `feed-cli-${target.id}.json`), JSON.stringify(part))
    console.log(`Command line archive: ${archive}`)
  }
}
