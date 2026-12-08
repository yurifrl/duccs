import {
  type CoreServices,
  type DuckDriver,
  MODEL_DRIVER_ID,
  type MessagePart,
  partsOf,
} from "@duck/contracts"

/**
 * The model driver (§3, step 5): the core resolves the prompt, the tools, the model and the
 * mounts, admits one turn and settles it when the turn can run no more; the driver only hands
 * the input over and returns the parts that turn wrote.
 */
export function createModelDriver(services: CoreServices): DuckDriver {
  return {
    id: MODEL_DRIVER_ID,
    async run(input): Promise<MessagePart[]> {
      return partsOf(await services.turns.run(input))
    },
  }
}
