/** The result a refused canvas call hands the model, one reason per line (§5, §6). */
export function refused(errors: readonly string[]): { output: string } {
  return { output: `nothing was written:\n- ${errors.join("\n- ")}` }
}
