import { describeOperation, localPolicy, operations, SurfaceClientSchema } from "@duck/contracts"

// The bundled compatibility matrix can be generated without starting a core or reading user data.
const manifest = Object.entries(operations).map(([id, definition]) => ({
  ...describeOperation(id, definition),
  owner: definition.owner,
  clients: SurfaceClientSchema.options.filter((surface) => localPolicy(id, definition, surface)),
}))

console.log(JSON.stringify(manifest, null, 2))
