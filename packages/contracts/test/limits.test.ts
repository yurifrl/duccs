import { describe, expect, test } from "bun:test"

import {
  DRIVE_POLL_MS,
  PROVIDER_RETRIES,
  PROVIDER_RETRY_PAUSE_MS,
  SCHEMA_FORM_MAX_DEPTH,
} from "../src/limits"

/**
 * The quantities the turn loop and the duck sheet read (F12): each one is `limits.ts`'s to
 * state, with the value it had where it lived.
 */
describe("the quantities the core and the shell read (F12)", () => {
  test("carry the values they had where they lived", () => {
    expect({ DRIVE_POLL_MS, PROVIDER_RETRIES, PROVIDER_RETRY_PAUSE_MS, SCHEMA_FORM_MAX_DEPTH }).toEqual(
      {
        DRIVE_POLL_MS: 50,
        PROVIDER_RETRIES: 2,
        PROVIDER_RETRY_PAUSE_MS: 400,
        SCHEMA_FORM_MAX_DEPTH: 3,
      },
    )
  })
})
