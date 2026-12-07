/** The one line a failed page call hands the model; the room shows no part (§5). */
export function refused(error: unknown): { output: string } {
  return { output: error instanceof Error ? error.message : String(error) }
}
