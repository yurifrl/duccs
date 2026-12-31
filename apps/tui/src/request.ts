import { operations, type CommandPayloads, type CommandReplies, type OperationClient } from "@duck/contracts"

export type Client = Pick<OperationClient, "invoke"> & Partial<Pick<OperationClient, "describe">>

/** Check wire replies before displaying them. Server error details stay off the terminal. */
export async function request<K extends keyof typeof operations & keyof CommandPayloads>(
  client: Client, name: K, input: CommandPayloads[K], signal?: AbortSignal,
): Promise<CommandReplies[K]> {
  signal?.throwIfAborted()
  const result = await client.invoke(name, input, signal)
  signal?.throwIfAborted()
  if (!result.ok) throw new Error("Operation unavailable")
  return operations[name].output.parse(result.payload) as CommandReplies[K]
}
