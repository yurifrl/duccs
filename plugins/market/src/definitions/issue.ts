import type { z } from "zod"

/** The first thing a schema refused, as `field: reason`. */
export function issue(error: z.ZodError): string {
  const first = error.issues[0]
  if (first === undefined) return "is not valid"
  const where = first.path.join(".")
  return where === "" ? first.message : `${where}: ${first.message}`
}
