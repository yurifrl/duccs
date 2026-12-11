import { afterAll, describe, expect, test } from "bun:test"
import { MAX_TOOL_OUTPUT_BYTES, WORK_MOUNT } from "@duck/contracts"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { callContext, fakeCore } from "../test-support"
import { bash, bashParameters, formatOutcome, runBash } from "./bash"
import { mountEnvName, SHELL_BIN_DIR, shellEnv } from "./env"


const root = await mkdtemp(join(tmpdir(), "duck-shell-"))
afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

/** The context a duck that holds /work is handed. */
function context() {
  return callContext(fakeCore(), { mounts: { [WORK_MOUNT]: root } })
}

describe("bash", () => {
  test("runs a command in /work and reports its exit and stdout", async () => {
    const result = await bash.execute({ command: "pwd; echo hi" }, context())
    expect(result.output.split("\n")[0]).toBe("exit 0")
    expect(result.output).toContain("stdout:")
    expect(result.output).toContain(root)
    expect(result.output).toContain("hi")
  })

  test("reports stderr in its own section", async () => {
    const result = await bash.execute({ command: "echo oops >&2" }, context())
    expect(result.output).toContain("stderr:\noops")
    expect(result.output).not.toContain("stdout:")
  })

  test("a failing command is a fact in the output, not a throw", async () => {
    const result = await bash.execute({ command: "exit 3" }, context())
    expect(result.output).toBe("exit 3")
  })

  test("hands the command its mounts as named variables", async () => {
    const result = await bash.execute({ command: `echo "$${mountEnvName(WORK_MOUNT)}"` }, context())
    expect(result.output).toContain(`stdout:\n${root}`)
  })

  test("a command that prints its environment finds PATH and no key the app holds", async () => {
    const saved = process.env.AIHUB_API_KEY
    process.env.AIHUB_API_KEY = "sk-live-from-the-app"
    try {
      const result = await bash.execute({ command: "env" }, context())
      expect(result.output).toMatch(/^PATH=/m)
      expect(result.output).not.toContain("sk-live-from-the-app")
    } finally {
      if (saved === undefined) delete process.env.AIHUB_API_KEY
      else process.env.AIHUB_API_KEY = saved
    }
  })

  test("a command printing 200k characters reaches the model cut, with the marker", async () => {
    const big = await bash.execute({ command: "yes x | head -c 200000" }, context())
    expect(big.output).toContain(`[output truncated at ${MAX_TOOL_OUTPUT_BYTES} bytes of 200000]`)
    expect(Buffer.byteLength(big.output, "utf8")).toBeLessThan(MAX_TOOL_OUTPUT_BYTES + 200)
  })

  test("refuses a duck with no /work, in one readable line", async () => {
    const result = await bash.execute({ command: "echo hi" }, callContext(fakeCore()))
    expect(result.output).toBe("This duck does not have /work mounted, so that call cannot run.")
  })

  test("answers in words when /work is there but its folder is gone", async () => {
    const gone = join(root, "gone")
    const result = await bash.execute(
      { command: "echo hi" },
      callContext(fakeCore(), { mounts: { [WORK_MOUNT]: gone } }),
    )
    expect(result.output).toContain("The command could not run in /work: ")
  })

  test("wants a non-empty command", () => {
    expect(bashParameters.safeParse({}).success).toBe(false)
    expect(bashParameters.safeParse({ command: "" }).success).toBe(false)
    expect(bashParameters.safeParse({ command: "echo hi" }).success).toBe(true)
  })
})

describe("runBash", () => {
  const env = shellEnv({})

  test("kills a command that outlives its timeout, children included, and names the timeout", async () => {
    const started = Date.now()
    // The pipe keeps a second process alive: if only the shell were killed, `cat` would hold the
    // pipe open and this read would wait out the whole `sleep`.
    const outcome = await runBash({ command: "sleep 5 | cat", cwd: root, env, timeoutMs: 50 })
    expect(outcome.timedOut).toBe(true)
    expect(outcome.exitCode).not.toBe(0)
    expect(formatOutcome(outcome)).toContain("[timed out after 50ms]")
    expect(Date.now() - started).toBeLessThan(2_000)
  })

  test("cuts a stream that overflows and carries the truncation marker", async () => {
    const outcome = await runBash({
      command: "head -c 200000 /dev/zero | tr '\\0' x",
      cwd: root,
      env,
    })
    expect(outcome.truncated).toBe(true)
    expect(outcome.stdout).toContain(`[output truncated at ${MAX_TOOL_OUTPUT_BYTES} bytes of 200000]`)
    expect(Buffer.byteLength(outcome.stdout, "utf8")).toBeLessThan(MAX_TOOL_OUTPUT_BYTES + 100)
  })

  test("passes a small output through untouched", async () => {
    const outcome = await runBash({ command: "printf 'a\\nb\\n'", cwd: root, env })
    expect(outcome.truncated).toBe(false)
    expect(outcome.stdout).toBe("a\nb\n")
  })
})

describe("shellEnv", () => {
  test("names each mount as a shell-safe variable", () => {
    expect(mountEnvName("/work")).toBe("DUCC_WORK")
    expect(mountEnvName("/skills/node-docs")).toBe("DUCC_SKILLS_NODE_DOCS")
    expect(mountEnvName("/home")).toBe("DUCC_HOME")
  })

  test("exports the mounts, keeps what a shell needs, and puts the shim first on PATH", () => {
    const env = shellEnv(
      { "/work": "/tmp/x", "/skills/node-docs": "/tmp/y" },
      { PATH: "/usr/bin", HOME: "/home/dana" },
    )
    expect(env.DUCC_WORK).toBe("/tmp/x")
    expect(env.DUCC_SKILLS_NODE_DOCS).toBe("/tmp/y")
    expect(env.HOME).toBe("/home/dana")
    expect(env.PATH).toBe(`${SHELL_BIN_DIR}:/usr/bin`)
    expect(env.BUN_SHIM_TARGET).toBe(process.execPath)
  })

  test("inherits exactly the listed variables and nothing else", () => {
    const env = shellEnv(
      {},
      {
        PATH: "/usr/bin",
        HOME: "/home/dana",
        USER: "dana",
        SHELL: "/bin/zsh",
        LANG: "en_US.UTF-8",
        TERM: "xterm-256color",
        TMPDIR: "/tmp",
        LOGNAME: "dana",
        TMP: "/tmp",
        TEMP: "/tmp",
        LC_ALL: "en_US.UTF-8",
        LC_CTYPE: "UTF-8",
        TZ: "UTC",
        AIHUB_API_KEY: "sk-live",
      },
    )
    expect(Object.keys(env).sort()).toEqual(
      ["BUN_SHIM_TARGET", "HOME", "LANG", "PATH", "SHELL", "TERM", "TMPDIR", "TZ", "USER"].sort(),
    )
  })


  test("keeps only the variables a shell needs from the base environment", () => {
    const env = shellEnv(
      {},
      { PATH: "/usr/bin", LANG: "pt_BR.UTF-8", AIHUB_API_KEY: "sk-live", GITHUB_TOKEN: "ghp_live" },
    )
    expect(env.LANG).toBe("pt_BR.UTF-8")
    expect(env).not.toHaveProperty("AIHUB_API_KEY")
    expect(env).not.toHaveProperty("GITHUB_TOKEN")
  })

  test("a duck's shell gets its own home, not the person's", () => {
    const env = shellEnv({ "/home": "/tmp/duck-home" }, { HOME: "/Users/someone" })
    expect(env.HOME).toBe("/tmp/duck-home")
  })

  test("the shim is on PATH even when the base environment has none", () => {
    expect(shellEnv({}, {}).PATH).toBe(SHELL_BIN_DIR)
  })

  test("`node` is Bun through the shipped shim, with no real Node on PATH", async () => {
    const saved = process.env.PATH
    // An empty folder holds no `node`, so only the shim's PATH entry can answer the call.
    process.env.PATH = root
    try {
      const result = await bash.execute({ command: 'node -e "console.log(1+1)"' }, context())
      expect(result.output).toContain("stdout:\n2")
    } finally {
      if (saved === undefined) delete process.env.PATH
      else process.env.PATH = saved
    }
  })
})
