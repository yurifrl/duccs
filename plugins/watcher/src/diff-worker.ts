import { diffText, wholeFile, type FileDiff } from "./diff"
import type { DiffJob, DiffReply } from "./diff-protocol"

/**
 * One diff, on a worker thread (§11): a file up to 1 MB never runs on the loop
 * that commits, so a slow diff cannot stall a turn's stream. The pool spawns
 * this file; it knows one job and nothing else.
 */

/** The two globals a worker thread owns; named here because this module runs in one. */
interface WorkerScope {
  onmessage: ((event: MessageEvent<DiffJob>) => void) | null
  postMessage(message: DiffReply): void
}

const scope = self as unknown as WorkerScope

scope.onmessage = (event) => {
  const job = event.data
  const diff: FileDiff =
    job.before === undefined
      ? wholeFile(job.after ?? "", job.path)
      : diffText(job.before, job.after ?? "", job.path)
  scope.postMessage({ id: job.id, patch: diff.patch, note: diff.note })
}
