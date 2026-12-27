import { expect, test } from "bun:test"
import { memorySecrets } from "@duck/contracts"
import { writeKey } from "./keys"

test("a failing provider store cannot expose the submitted key or backend error", async () => {
  const secret = crypto.randomUUID()
  const fail = async () => { throw new Error("internal details " + secret) }
  for (const value of [secret, null]) {
    const store = { ...memorySecrets(), set: fail, delete: fail }
    const failure = await writeKey(store, { provider: "openrouter", value }).catch(error => error)
    expect(failure).toBeInstanceOf(Error)
    expect(failure.message).toContain("Could not update")
    expect(failure.message).not.toContain(secret)
    expect(failure.message).not.toContain("internal details")
    expect(failure.cause).toBeUndefined()
  }
})
