import { collect, type ProfileJob } from "../src/browser/allocations"
import { handleJob } from "../src/browser/assets"

handleJob(async (job: ProfileJob) => {
  const snapshots: Uint8Array[] = []
  const result = await collect(job, snapshot => ({
    fixture: { observe(index: number) {
      if (index !== snapshots.length || index > 4) throw new Error("Unexpected allocation checkpoint")
      snapshots.push(snapshot())
    } },
  }))
  return { ...result, snapshots: [...snapshots, result.bytes] }
})
