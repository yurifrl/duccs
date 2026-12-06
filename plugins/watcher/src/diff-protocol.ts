/**
 * The message a diff worker and its pool agree on. Types only, and no side
 * effect: the pool imports this, the worker imports this, and neither drags the
 * other's top-level code in.
 */

/** One file's two versions, sent to a worker. */
export interface DiffJob {
  id: number
  path: string
  before?: string
  after?: string
}

/** The `FileDiff` fields, flat so they cross the worker boundary as data. */
export interface DiffReply {
  id: number
  patch: string
  note?: string
}
