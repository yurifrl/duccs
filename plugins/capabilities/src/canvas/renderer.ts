import {
  CanvasCapabilityConfigSchema,
  type Renderer,
  type ToolContext,
} from "@duck/contracts"

/** The renderer one canvas call draws with, or the line that says why there is none (§3, §6). */
export type RendererFound = { renderer: Renderer } | { refusal: string }

/**
 * The renderer a duck's canvas draws with (§3, §6): its config names one, and the
 * host's registry answers with that renderer's core half. A capability never
 * imports the plugin that carries a renderer, so the registry is the only way in.
 */
export function rendererOf(ctx: ToolContext): RendererFound {
  const config = CanvasCapabilityConfigSchema.safeParse(ctx.config)
  if (!config.success) {
    return {
      refusal: `this duck's canvas config names no renderer (one of json-render, openui)`,
    }
  }
  const found = ctx.services.renderers.get(config.data.renderer)
  if (found === undefined) {
    return {
      refusal:
        `no plugin answers for the "${config.data.renderer}" canvas renderer, so this ` +
        `duck's canvas cannot be validated, patched or drawn`,
    }
  }
  return { renderer: found }
}
