import { handleJob } from "./assets"
import { compileClang } from "./clang"
import type { BuildJob, Compiler } from "./compilers"
import { seal } from "./memory-limit"
import { compileRust } from "./rust"
import { compileZig } from "./zig"

const compilers: Record<BuildJob["input"]["language"], Compiler> = {
  c: compileClang, cpp: compileClang, rust: compileRust, zig: compileZig,
}

handleJob(async (job: BuildJob) => seal(await compilers[job.input.language](job)))
