import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import {
  DRIVE_POLL_MS,
  MAX_DEPTH,
  PROVIDER_RETRIES,
  PROVIDER_RETRY_PAUSE_MS,
} from "../src/limits"

const ROOT = join(import.meta.dir, "..", "..", "..")

/**
 * The quantities the turn loop and the duck sheet read (F12): each one is `limits.ts`'s to
 * state, with the value it had where it lived, and the module that reads it takes it from the
 * contract instead of declaring it again.
 */
const MOVED = [
  { name: "DRIVE_POLL_MS", consumer: "packages/core/src/ducks/session.ts" },
  { name: "PROVIDER_RETRIES", consumer: "packages/core/src/ducks/session.ts" },
  { name: "PROVIDER_RETRY_PAUSE_MS", consumer: "packages/core/src/ducks/session.ts" },
  { name: "MAX_DEPTH", consumer: "packages/ui/src/shell/SchemaForm.tsx" },
]

describe("the quantities the core and the shell read (F12)", () => {
  test("carry the values they had where they lived", () => {
    expect({ DRIVE_POLL_MS, PROVIDER_RETRIES, PROVIDER_RETRY_PAUSE_MS, MAX_DEPTH }).toEqual({
      DRIVE_POLL_MS: 50,
      PROVIDER_RETRIES: 2,
      PROVIDER_RETRY_PAUSE_MS: 400,
      MAX_DEPTH: 3,
    })
  })

  test("are declared here, and imported by the module that reads them", () => {
    for (const { name, consumer } of MOVED) {
      const source = readFileSync(join(ROOT, consumer), "utf8")
      expect(source).not.toMatch(new RegExp(`\\bconst ${name}\\b`))
      expect(source).toMatch(new RegExp(`\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*"@duck/contracts"`))
    }
  })
})
