import { collect, type ProfileJob } from "./allocations"
import { handleJob } from "./assets"

handleJob((job: ProfileJob) => collect(job))
