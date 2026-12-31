import { DIFF_WORKERS } from "@duck/contracts"

import { diffText, wholeFile, type FileDiff } from "./diff"
import type { DiffJob, DiffReply } from "./diff-protocol"

/**
 * The two-worker pool §11 pins: a diff never runs on the loop that commits, so a
 * 1 MB file cannot stall a turn. A job that arrives while every worker is busy
 * waits in arrival order. If no worker can start at all, jobs run on this thread
 * rather than being dropped; a worker that dies mid-flight takes only its own job
 * down with it.
 */

export interface DiffRequest {
  path: string
  before?: string
  after?: string
}

export interface Differ {
  diff(request: DiffRequest): Promise<FileDiff>
  /** Terminates the workers; an outstanding request never settles afterwards. */
  close(): void
}

interface Pending {
  job: DiffJob
  settle(diff: FileDiff): void
  fail(error: unknown): void
}

interface WorkerSlot {
  worker: Worker
  /** The job this worker is drawing, absent when it is free. */
  jobId?: number
}

/** Diffs on this thread: the fallback when no worker can start, and what tests call directly. */
export function diffInline(request: DiffRequest): FileDiff {
  if (request.before === undefined) return wholeFile(request.after ?? "", request.path)
  return diffText(request.before, request.after ?? "", request.path)
}

function spawnWorker(): Worker {
  return new Worker(new URL("./diff-worker.js", import.meta.url).href, { type: "module" })
}

export function createDiffer(poolSize: number = DIFF_WORKERS): Differ {
  const slots: WorkerSlot[] = []
  const queue: Pending[] = []
  const inFlight = new Map<number, Pending>()
  let nextId = 1
  let closed = false
  let inline = false

  const drainInline = (): void => {
    inline = true
    while (queue.length > 0) {
      const pending = queue.shift()
      if (!pending) break
      try {
        pending.settle(diffInline(pending.job))
      } catch (error) {
        pending.fail(error)
      }
    }
  }

  const pump = (): void => {
    if (inline) {
      drainInline()
      return
    }
    if (closed) return
    for (const slot of slots) {
      if (queue.length === 0) return
      if (slot.jobId !== undefined) continue
      const pending = queue.shift()
      if (!pending) return
      slot.jobId = pending.job.id
      inFlight.set(pending.job.id, pending)
      slot.worker.postMessage(pending.job)
    }
  }

  const dropSlot = (slot: WorkerSlot, error: unknown): void => {
    slot.worker.terminate()
    const index = slots.indexOf(slot)
    if (index >= 0) slots.splice(index, 1)
    if (slot.jobId !== undefined) {
      const failed = inFlight.get(slot.jobId)
      inFlight.delete(slot.jobId)
      failed?.fail(error)
    }
    if (slots.length === 0) drainInline()
    else pump()
  }

  for (let index = 0; index < poolSize; index += 1) {
    let worker: Worker
    try {
      worker = spawnWorker()
    } catch {
      // No worker threads here (a locked-down runtime); the remaining jobs go inline.
      if (slots.length === 0) inline = true
      break
    }
    const slot: WorkerSlot = { worker }
    worker.onmessage = (event: MessageEvent<DiffReply>) => {
      const reply = event.data
      const pending = inFlight.get(reply.id)
      inFlight.delete(reply.id)
      slot.jobId = undefined
      pending?.settle({ patch: reply.patch, note: reply.note })
      pump()
    }
    worker.onerror = (event: ErrorEvent) => {
      dropSlot(slot, event.error ?? new Error(event.message))
    }
    slots.push(slot)
  }
  if (inline) drainInline()

  return {
    diff(request) {
      if (closed) return Promise.reject(new Error("the diff pool is closed"))
      const job: DiffJob = {
        id: nextId++,
        path: request.path,
        before: request.before,
        after: request.after,
      }
      if (inline) {
        try {
          return Promise.resolve(diffInline(job))
        } catch (error) {
          return Promise.reject(error)
        }
      }
      const { promise, resolve, reject } = Promise.withResolvers<FileDiff>()
      queue.push({ job, settle: resolve, fail: reject })
      pump()
      return promise
    },

    close() {
      if (closed) return
      closed = true
      for (const slot of slots) slot.worker.terminate()
      slots.length = 0
      const stop = new Error("the diff pool is closed")
      for (const pending of queue) pending.fail(stop)
      queue.length = 0
      for (const pending of inFlight.values()) pending.fail(stop)
      inFlight.clear()
    },
  }
}
