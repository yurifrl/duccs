import {
  type DocumentWrite,
  type DuckMemory,
  DuckMemorySchema,
  type ToolContext,
} from "@duck/contracts"

/**
 * A duck's memories live in `duck-memory/<duckId>`, a document of their own, so compaction
 * never touches them (§3). These two helpers are the only place the shape is read or written.
 */
export async function readMemory(ctx: ToolContext): Promise<DuckMemory> {
  const stored = await ctx.services.engine.reader.document("duck-memory", ctx.duckId)
  if (!stored) return { duckId: ctx.duckId, entries: [] }
  const memory = DuckMemorySchema.safeParse(stored.body)
  return memory.success ? memory.data : { duckId: ctx.duckId, entries: [] }
}

export function memoryDocument(memory: DuckMemory): DocumentWrite {
  return { kind: "duck-memory", id: memory.duckId, body: memory }
}

export async function writeMemory(ctx: ToolContext, memory: DuckMemory): Promise<void> {
  await ctx.services.engine.commit({
    conversation: ctx.conversationId,
    documents: [memoryDocument(memory)],
  })
}
