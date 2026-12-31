import { expect, test } from "bun:test"
import { FILES_TAB_TYPE } from "@duck/contracts"

import { filesCompleteHook } from "./complete"
import { filesPickHook } from "./pick"
import registerFiles from "./production"

test("production registers the Files tab without watcher tasks, tools or disk hooks", () => {
  expect(registerFiles()).toEqual({ tabTypes: [{ id: FILES_TAB_TYPE, title: "files", channel: true }] })
})

test("local file hooks refuse a host without paths before opening a picker or directory", () => {
  expect(() => filesCompleteHook({})).toThrow("requires local filesystem access")
  expect(() => filesPickHook({})).toThrow("requires local filesystem access")
})
