/** Each owner keeps its own queue. Publish every reservation before yielding so
 * two overlapping writes cannot each hold a key the other needs. */
export function createWriteOrder() {
  const writing = new Map<string, Promise<void>>()

  return function inTurn<T>(keys: readonly string[], write: () => Promise<T>): Promise<T> {
    const reserved = [...new Set(keys)].sort()
    const ready = Promise.all(reserved.map((key) => writing.get(key)))
    const done = ready.then(write)

    function release() {
      for (const key of reserved) {
        if (writing.get(key) === settled) writing.delete(key)
      }
    }

    const settled = done.then(release, release)
    for (const key of reserved) writing.set(key, settled)
    return done
  }
}
