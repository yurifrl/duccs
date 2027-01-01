import { STOP_SHARED_CORE, WORKER } from "./runtime"
import { shared, stopping, windowed } from "./session"

const role =
  process.argv.includes(WORKER) ? shared
  : process.argv.includes(STOP_SHARED_CORE) ? stopping
  : windowed
await role()
