import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { connect, connectLink, deploymentTransport, type SocketLike } from "../packages/client/src"
import { WIRE_LAUNCH_PREFIX, WIRE_TOKEN_PARAM, libraryPath } from "../packages/contracts/src"
import { postgresFixture } from "../packages/engine-pi/src/test-support"
import { request } from "../packages/app/scripts/coding-fixture"
import { verifiedRelease } from "./release"
import { verifyAssets } from "./verify-release"

// The DOM declarations omit Bun's options overload. This test runs on Bun.
const OriginSocket = WebSocket as unknown as new (url: string, options: Bun.WebSocketOptions) => SocketLike

const root = resolve(import.meta.dir, "..")
const database = process.env.DUCC_TEST_POSTGRES_URL
if (!database) throw new Error("Set DUCC_TEST_POSTGRES_URL to a dedicated test database")
const web = await verifiedRelease(process.env.DUCK_WEB_OUT ?? join(root, "apps/web/dist"))
const binary = join(root, "dist", "ducc-production")

/** Only the executable and PostgreSQL are available. Each launch gets fresh browser credentials. */
async function launch(url: string, home: string, secretsKey: string) {
  const token = crypto.randomUUID()
  const application = "ducc-check-" + crypto.randomUUID()
  const databaseAddress = new URL(url)
  databaseAddress.searchParams.set("application_name", application)
  const child = Bun.spawn([binary], {
    cwd: home, stdin: "ignore", stdout: "pipe", stderr: "inherit",
    env: {
      HOME: home, PATH: home, DUCK_DATA_DIR: join(home, "data"), DUCK_CONFIG_DIR: join(home, "config"),
      DATABASE_URL: databaseAddress.href, DUCC_TOKEN: token, DUCC_PORT: "0", DUCC_SECRETS_KEY: secretsKey,
      DUCC_AUTH_MODE: "token",
    },
  })
  async function stop() {
    if (child.exitCode === null) child.kill("SIGTERM")
    await child.exited
  }
  const timer = setTimeout(() => child.kill(), 20_000)
  try {
    let output = ""
    for await (const chunk of child.stdout) {
      output += new TextDecoder().decode(chunk)
      assert(!output.includes(token), "A configured deployment token leaked to stdout")
      assert(!output.includes(secretsKey), "The provider encryption key leaked to stdout")
      const line = output.split("\n").slice(0, -1).find(row => row.startsWith(WIRE_LAUNCH_PREFIX))
      if (!line) continue
      const address = new URL(line.slice(WIRE_LAUNCH_PREFIX.length))
      address.searchParams.set(WIRE_TOKEN_PARAM, token)
      const [link, browser] = await Promise.all([
        connect(address.href, "web"),
        connectLink({
          ...deploymentTransport(address.origin, token),
          socket: url => new OriginSocket(url, { headers: { Origin: address.origin } }),
        }, "web"),
      ])
      return {
        link, browser, application, origin: address.origin,
        async expectLostSession() {
          const deadline = Promise.withResolvers<never>()
          const timer = setTimeout(() => deadline.reject(new Error("Server kept running without a database lock")), 10_000)
          try {
            assert.equal(await Promise.race([child.exited, deadline.promise]), 1)
          } finally {
            clearTimeout(timer)
          }
        },
        async close() {
          browser.close()
          link.close()
          if (child.exitCode === null) {
            await stop()
            assert.equal(child.exitCode, 0)
          }
          assert.deepEqual(await readdir(home), [], "The server wrote to its empty home directory")
        },
      }
    }
    throw new Error("The production server did not start")
  } catch (error) {
    await stop()
    throw error
  } finally {
    clearTimeout(timer)
  }
}

const home = await mkdtemp(join(tmpdir(), "ducc-production-"))
try {
  const fixture = await postgresFixture(database)
  try {
    const secretsKey = randomBytes(32).toString("hex")
    const first = await launch(fixture.url, home, secretsKey)
    const text = "A persistent draft " + crypto.randomUUID()
    let draft: { id: string; roomId: string }
    try {
      const { id: roomId } = await request(first.link, "room.create", { name: "Drafts", duckIds: [] })
      const duckId = "duck"
      const [definition, settings] = await Promise.all([
        request(first.link, "duck.get", { duckId }),
        request(first.link, "settings.get", {}),
      ])
      assert(definition?.spec.bundled, "The shipped pair programmer must be available on a fresh server")
      const { spec, version } = definition
      assert.equal((await first.link.request("duck.save", {
        duckId, spec: { ...spec, name: "Changed" }, expectedVersion: version,
      })).ok, false)
      const write = { provider: "openrouter", value: crypto.randomUUID() }
      assert.equal((await first.link.request("providers.key.set", write)).ok, false)
      await request(first.browser, "providers.key.set", write)
      const [prompt, after, debug] = await Promise.all([
        request(first.browser, "prompt.resolve", { duckId, roomId }),
        request(first.browser, "settings.get", {}),
        request(first.browser, "debug.snapshot", {}),
      ])
      assert.equal(prompt.model?.provider, write.provider)
      assert(!JSON.stringify([after, debug]).includes(write.value), "The key leaked into the workspace")
      assert.deepEqual(after, settings)
      const file = await request(first.link, "library.create", { roomId, name: "notes.md" })
      const key = { id: file.id, roomId }
      const [assets, saved] = await Promise.all([
        verifyAssets(first.origin, web, "production"),
        request(first.link, "library.write", { ...key, text, expectedVersion: file.version }),
      ])
      assert.equal((await first.link.request("watch.get", { roomId })).ok, false)
      assert.equal((await first.link.request("workspace.list", {})).ok, false)
      assert.equal((await first.link.request("library.saveAs", {
        ...key, path: join(home, file.name), expectedVersion: saved.version,
      })).ok, false)
      console.log("Verified embedded release", web.id, assets)
      draft = key
      // Only the uniquely named child in this disposable fixture can be selected.
      const terminated = await fixture.admin`
        SELECT pg_terminate_backend(pid, 3000) AS stopped FROM pg_stat_activity
        WHERE datname = current_database() AND usename = current_user
          AND application_name = ${first.application} AND pid <> pg_backend_pid()
      `
      assert.equal(terminated.length, 1)
      assert.equal(terminated[0]?.stopped, true)
      await first.expectLostSession()
    } finally {
      await first.close()
    }

    const second = await launch(fixture.url, home, secretsKey)
    try {
      const provider = "openrouter"
      const keySaved = async () => (await request(second.browser, "providers.list", {}))
        .providers.find(row => row.id === provider)?.key?.saved
      assert.equal(await keySaved(), true)
      await request(second.browser, "providers.key.set", { provider, value: null })
      assert.equal(await keySaved(), false)
      const saved = await request(second.link, "library.read", draft)
      assert.equal(saved.text, text)
      await request(second.link, "message.post", {
        roomId: draft.roomId, text: "Review", refs: [{ kind: "file", id: libraryPath(saved) }],
      })
      await request(second.link, "room.delete", { roomId: draft.roomId })
      const { files } = await request(second.link, "library.list", {})
      assert.deepEqual(files.map(file => [file.id, file.roomIds]), [[saved.id, []]])
    } finally {
      await second.close()
    }
    console.log("Verified bundled ducks, recovery after losing the database lock, provider keys, mentions, file preservation and empty home.")
  } finally {
    await fixture.close()
  }
} finally {
  await rm(home, { recursive: true, force: true })
}
