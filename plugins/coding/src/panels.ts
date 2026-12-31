import { codingGrant } from "@duck/contracts"

export const panelOwners = {
  problems: { title: "Problems", owner: codingGrant("diagnostics") },
  debug: { title: "Debug", owner: codingGrant("stack") },
  memory: { title: "Memory", owner: codingGrant("memory") },
  heap: { title: "Heap", owner: codingGrant("heap") },
  output: { title: "Output", owner: codingGrant("output") },
  tests: { title: "Tests", owner: codingGrant("output") },
} as const

export type PanelName = keyof typeof panelOwners
