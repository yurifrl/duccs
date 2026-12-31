import { pageTitleFor, settingAt, type ToolContext } from "@duck/contracts"
import { z } from "zod"

export const PageConfigSchema = z.object({ pageTitle: z.string().trim().optional() })

export function pageTitleRule(type: string) {
  return { type, path: ["pageTitle"] }
}

export function newPageTitle(ctx: ToolContext, producerId: string, title?: string, path = ["pageTitle"]) {
  return pageTitleFor(ctx.capabilityId ?? producerId, title, settingAt(ctx.config, path))
}
