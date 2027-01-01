import { STOP_SHARED_CORE, WORKER } from "./runtime"
import { retiring, shared, windowed } from "./session"

const role =
  process.argv.includes(WORKER) ? shared
  : process.argv.includes(STOP_SHARED_CORE) ? retiring
  : windowed
await role()
