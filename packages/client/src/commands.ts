import type { WorkspaceCommand } from "@duck/contracts"

/** Keep unavailable commands visible with their reasons, but skip them when navigating. */
export function commandChoices(commands: readonly WorkspaceCommand[], term: string, selected: number) {
  const query = term.trim().toLowerCase()
  const choices = commands.filter(item => `${item.title} ${item.detail}`.toLowerCase().includes(query))
  const enabled: number[] = []
  choices.forEach((item, index) => {
    if (!item.disabled) enabled.push(index)
  })
  const cursor = Math.max(0, enabled.indexOf(selected))
  const active = enabled[cursor] ?? -1

  function move(by: number): number {
    const count = enabled.length
    if (!count) return -1
    return enabled[((cursor + by) % count + count) % count]
  }

  return { choices, active, move }
}
