import {
  CODING_LIMITS, type CodingWorker, CommandError,
} from "@duck/contracts"

interface Lease {
  windowId: string
  attachmentId: string
  worker: CodingWorker
  cost: number
}

interface Waiting extends Lease {
  resolve(id: string): void
  reject(error: Error): void
  stop(): void
}

/** One pool in the loaded plugin. Debug needs a matching LLDB/target pair or neither slot. */
export function createWorkerPool() {
  const active = new Map<string, Lease>()
  const pending = new Map<string, Waiting>()

  function allocate(job: Lease): string | undefined {
    let total = 0, local = 0
    for (const item of active.values()) {
      total += item.cost
      if (item.windowId !== job.windowId) continue
      if (item.worker === "debug" && job.worker === "debug") return
      local += item.cost
    }
    if (total + job.cost > CODING_LIMITS.processWorkers || local + job.cost > CODING_LIMITS.workers) return
    const id = crypto.randomUUID()
    active.set(id, { windowId: job.windowId, attachmentId: job.attachmentId, worker: job.worker, cost: job.cost })
    return id
  }

  function drain() {
    for (const job of pending.values()) {
      const id = allocate(job)
      if (id) {
        job.stop()
        job.resolve(id)
      }
    }
  }

  function acquire(windowId: string, attachmentId: string, worker: CodingWorker, signal: AbortSignal): Promise<string> {
    if (signal.aborted) return Promise.reject(new CommandError("cancelled", "Worker request cancelled."))
    const previous = pending.get(attachmentId)
    if (previous) {
      previous.stop()
      previous.reject(new CommandError("stale", "A newer request replaced this work."))
    }
    const job = { windowId, attachmentId, worker, cost: worker === "debug" ? 2 : 1 }
    const id = allocate(job)
    if (id) return Promise.resolve(id)
    return new Promise((resolve, reject) => {
      const abort = () => {
        stop()
        reject(new CommandError("cancelled", "Worker request cancelled."))
      }
      const timer = setTimeout(() => {
        stop()
        reject(new CommandError("busy", "All browser worker slots are occupied."))
      }, CODING_LIMITS.queueMs)
      function stop() {
        clearTimeout(timer)
        signal.removeEventListener("abort", abort)
        pending.delete(attachmentId)
      }
      signal.addEventListener("abort", abort, { once: true })
      pending.set(attachmentId, { ...job, resolve, reject, stop })
    })
  }

  function release(windowId: string, id: string) {
    const current = active.get(id)
    if (!current) return
    if (current.windowId !== windowId) throw new CommandError("forbidden", "This lease belongs to another window.")
    active.delete(id)
    drain()
  }

  function detach(attachmentId: string) {
    const waiting = pending.get(attachmentId)
    if (waiting) {
      waiting.stop()
      waiting.reject(new CommandError("unavailable", "Project detached."))
    }
    for (const [id, job] of active) if (job.attachmentId === attachmentId) active.delete(id)
    drain()
  }

  return { acquire, release, detach, size: () => ({ active: active.size, waiting: pending.size }) }
}
