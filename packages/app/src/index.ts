import { WORKER } from "./runtime"
import { shared, windowed } from "./session"

await (process.argv.includes(WORKER) ? shared() : windowed())
