import { expect, test } from "bun:test"
import type { WorkspaceCommand } from "@duck/contracts"
import { commandChoices } from "./commands"

const commands: readonly WorkspaceCommand[] = [
  { title: "Save", detail: "File", disabled: "Already saved", run() {} },
  { title: "Open file", detail: "Workspace", shortcut: "Ctrl+O", run() {} },
  { title: "Close", detail: "File", disabled: "No open file", run() {} },
  { title: "Settings", detail: "Workspace", run() {} },
  { title: "New file", detail: "Workspace", run() {} },
]

test("search matches titles and details in source order and preserves each command", () => {
  const { choices, active } = commandChoices(commands, "  FiLe  ", 3)
  expect(choices).toEqual([commands[0], commands[1], commands[2], commands[4]])
  expect(choices[active]).toBe(commands[4])
  expect(commandChoices(commands, "file work", 0).choices).toEqual([commands[1], commands[4]])
})

test("navigation wraps across enabled choices and skips disabled rows", () => {
  const { active, move } = commandChoices(commands, "", 0)
  expect(active).toBe(1)
  expect(move(1)).toBe(3)
  expect(move(-1)).toBe(4)
  expect(commandChoices(commands, "", 4).move(1)).toBe(1)
  expect(commandChoices(commands, "", 3).move(-1)).toBe(1)
})

test("stale indices fall back to the first enabled result", () => {
  const { active, move } = commandChoices(commands, "open", 4)
  expect(active).toBe(0)
  expect(move(-1)).toBe(0)
})

test("unavailable and empty results have no active command", () => {
  for (const term of ["save", "unmatched"]) {
    const { active, move } = commandChoices(commands, term, 0)
    expect(active).toBe(-1)
    expect(move(1)).toBe(-1)
    expect(move(-1)).toBe(-1)
  }
})
