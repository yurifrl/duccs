import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

/** Use the same Chrome for Testing installation as Chrome Dev, but never attach
 * to the user's DevTools endpoint or reuse a persistent user profile. */
async function devChrome() {
  const bin = process.env.CHROME_BIN ?? process.env.AGENT_BROWSER_EXECUTABLE_PATH
  if (bin) return bin
  const candidates = [".local/share/puppeteer/chrome", ".cache/puppeteer/chrome"]
    .map(dir => join(homedir(), dir)).filter(dir => existsSync(dir))
  const pattern = new Bun.Glob(process.platform === "darwin"
    ? "**/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
    : "**/chrome")
  const matches = await Promise.all(candidates.map(cwd => Array.fromAsync(pattern.scan({ cwd, absolute: true }))))
  const path = matches.flat().sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1)
  if (!path) throw new Error("Set CHROME_BIN to the Chrome for Testing executable")
  return path
}

interface BatchResult {
  success: boolean
  index: number
  result?: { snapshot?: string; result?: unknown; path?: string; requests?: { url: string }[] }
}

export function codingBrowser(profile: string) {
  const session = "duccs-coding-" + crypto.randomUUID().slice(0, 12)
  let running = false
  let origin: string | undefined

  async function run(args: string[], steps?: string[][]) {
    const job = Bun.spawn(["agent-browser", "--session", session, ...args], {
      env: {
        HOME: homedir(), PATH: process.env.PATH, TMPDIR: process.env.TMPDIR,
        AGENT_BROWSER_NO_VERSION_CHECK: "1",
      },
      stdin: steps ? new Blob([JSON.stringify(steps)]) : "ignore",
      stdout: "pipe", stderr: "ignore",
    })
    const [code, raw] = await Promise.all([job.exited, new Response(job.stdout).text()])
    // Never print stdout or stderr. A navigation failure can include its launch token.
    if (!steps) {
      if (code) throw new Error("Could not stop Chrome")
      return []
    }
    let results: BatchResult[]
    try {
      results = JSON.parse(raw)
    } catch {
      throw new Error("agent-browser returned no batch results")
    }
    const failed = results.find(row => !row.success)
    if (failed || code || results.length !== steps.length) {
      const index = failed?.index ?? results.length
      throw new Error(`Chrome step ${index + 1} failed (${steps[index]?.[0] ?? "batch"})`)
    }
    return results.map(row => row.result)
  }

  const batch = ["batch", "--json", "--bail", "--omit-command"]
  return {
    session,
    async open(url: string) {
      const chrome = await devChrome()
      running = true
      await run([
        "--profile", profile, "--executable-path", chrome, "--args",
        "--proxy-server=http://127.0.0.1:1,--disable-background-networking,--disable-component-update", ...batch,
      ], [["open", url], ["set", "viewport", "1800", "1080"]])
      origin = new URL(url).origin
    },
    browser: (...steps: string[][]) => run(batch, steps),
    async close() {
      if (!running) return 0
      try {
        if (!origin) return 0
        // agent-browser includes headers and launch tokens. Never emit the raw journal.
        const [journal] = await run(batch, [["network", "requests"]])
        const requests = journal?.requests
        if (!requests?.length) throw new Error("Chrome did not capture the fixture's network requests")
        const socket = origin.replace(/^http:/, "ws:")
        for (const { url } of requests) {
          const request = URL.parse(url)
          if (request?.origin === origin || request?.origin === socket || request?.protocol === "data:") continue
          throw new Error("The browser attempted a request outside the isolated app")
        }
        return requests.length
      } finally {
        await run(["close"])
        running = false
        origin = undefined
      }
    },
  }
}
