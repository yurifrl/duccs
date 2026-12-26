import { z } from "zod"

export const CodingConfigSchema = z.object({
  enabled: z.boolean().default(true).meta({ title: "Allow this action" }),
})
export const ContextConfigSchema = CodingConfigSchema.extend({
  maxCharacters: z.number().int().min(1).max(16_384).default(4096).meta({
    title: "Maximum selection length",
    description: "Longer selections require a smaller range before sharing.",
  }),
})

export const contextFields = z.toJSONSchema(ContextConfigSchema, { io: "input" })
