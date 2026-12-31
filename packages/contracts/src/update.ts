import { z } from "zod"
import type { OperationDefinition } from "./operation"

/**
 * The build that replaces the one running, as whatever can install it reports it to the app's
 * page: the desktop shell for its own copy, the updater plugin for an installed command line.
 */
export const AppUpdateSchema = z.strictObject({
  version: z.string().min(1),
  current: z.string().min(1),
  /** What changed, as Markdown. */
  notes: z.string(),
  /** What the page says where the install button would be, when pressing one could do nothing:
   * another program owns this copy, or the build is installed and waits for a restart. */
  blocked: z.string().min(1).nullish(),
})
export type AppUpdate = z.infer<typeof AppUpdateSchema>

const nothing = z.strictObject({})

function operation<O>(description: string, effect: OperationDefinition["effect"], output: z.ZodType<O>) {
  return { description, input: nothing, output, effect, expose: ["cli", "web"] } satisfies OperationDefinition<object, O>
}

/** What the updater plugin answers. The command line and the app's page ask the same questions. */
export const updateOperations = {
  "update.check": operation("Ask whether a newer build of DUCC can be installed", "read",
    z.strictObject({ current: z.string(), update: AppUpdateSchema.nullable() })),
  "update.install": operation("Install the newest build of DUCC, which runs the next time DUCC starts", "write",
    z.strictObject({ installed: z.string() })),
}
export type UpdateOperation = keyof typeof updateOperations
export type UpdateResult<K extends UpdateOperation> = z.infer<(typeof updateOperations)[K]["output"]>
