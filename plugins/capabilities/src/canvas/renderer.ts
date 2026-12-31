import {
  type Renderer,
  type ToolContext,
} from "@duck/contracts"
import { CanvasConfigSchema } from "./config"

/** The renderer one canvas call draws with, or the line that says why there is none (§3, §6). */
export type RendererFound = { renderer: Renderer } | { refusal: string }

/**
 * The renderer a duck's canvas draws with (§3, §6): its config names one, and the
 * host's registry answers with that renderer's core half. A capability never
 * imports the plugin that carries a renderer, so the registry is the only way in.
 */
export function rendererOf(ctx: ToolContext): RendererFound {
  const config = CanvasConfigSchema.safeParse(ctx.config)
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

/**
 * What a model meant by a tool argument (§5): real providers often send a structured argument as its
 * JSON text. A renderer whose source is text (OpenUI's program) accepts the string as it is, so the
 * string is tried first; only when the renderer refuses it and it parses as JSON is the parsed value
 * offered instead. `accepts` is the renderer's own check, so no renderer's format is guessed here.
 */
export function asRendererInput(value: unknown, accepts: (candidate: unknown) => boolean): unknown {
  if (typeof value !== "string" || accepts(value)) return value
  try {
    const parsed: unknown = JSON.parse(value)
    return accepts(parsed) ? parsed : value
  } catch {
    return value
  }
}
