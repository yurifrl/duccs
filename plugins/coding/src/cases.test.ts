import { expect, test } from "bun:test"
import { CODING_LIMITS } from "@duck/contracts/limits"

import { compareTest, newTest, testCaseError } from "./cases"

test("literal arguments and stdin count as UTF-8, including each argument's terminator", () => {
  const sample = newTest(1)
  const limit = CODING_LIMITS.runOutputBytes
  sample.args = ["", "末"]
  sample.stdin = "x".repeat(limit - 5)
  expect(testCaseError(sample)).toBeUndefined()
  expect(testCaseError({ ...sample, stdin: sample.stdin + "x" })).toContain("standard input")
  expect(testCaseError({ ...sample, args: ["a\0b"] })).toContain("NUL")
  sample.stdout = "é".repeat(limit / 2)
  expect(testCaseError(sample)).toBeUndefined()
  expect(testCaseError({ ...sample, stderr: "\n" })).toContain("output")
})

test("the expected exit must fit the guest's i32 status", () => {
  const sample = newTest(1)
  for (const exitCode of [-2147483648, 0, 2147483647])
    expect(testCaseError({ ...sample, exitCode })).toBeUndefined()
  for (const exitCode of [-2147483649, 0.2, NaN, Infinity, 2147483648])
    expect(testCaseError({ ...sample, exitCode })).toContain("32-bit")
})

test("compare literal output without stripping trailing whitespace or normalizing newlines", () => {
  const sample = { ...newTest(1), stdout: "é \r\n", stderr: " \n", exitCode: 5 }
  const actual = { stdout: sample.stdout, stderr: sample.stderr, exitCode: 5 }
  const run = { ...actual, memory: new ArrayBuffer(10), capturedAt: 0 }
  expect(compareTest(sample, run)).toEqual({ status: "passed", ...actual })
  expect(compareTest(sample, { ...run, stdout: "é \n", stderr: " ", exitCode: 0 })).toEqual({
    status: "failed", error: "Mismatch in stdout, stderr, exitCode", stdout: "é \n", stderr: " ", exitCode: 0,
  })
})

test("incomplete or trapped output cannot pass even when every available field matches", () => {
  const sample = newTest(1)
  const run = { stdout: "", stderr: "", exitCode: 0, capturedAt: 0 }
  for (const partial of [{ truncated: true }, { trap: [] }, { exitCode: null }, { error: "Worker failed" }])
    expect(compareTest(sample, { ...run, ...partial }).status).toBe("error")
})
