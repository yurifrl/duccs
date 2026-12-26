/** Separate from latency runs. Runtime.queryObjects may cause garbage collection.
 * Chrome exposes isolate heap counters and Wasm lengths, not resident bytes per
 * worker. Keep these observations apart from OS resident bytes per process. */
interface Target { id: string; type: string; url: string; webSocketDebuggerUrl: string }
interface Heap { usedSize: number; totalSize: number; embedderHeapUsedSize: number; backingStorageSize: number }
interface Counters { heap: Heap; linearBytes: number[] }
interface Process { id: number; type: string }
interface Observed { atMs: number; workers: (Pick<Target, "id" | "url"> & Partial<Counters>)[]; resident: Record<string, number> }

async function inspect<T>(url: URL, read: (call: <R>(method: string, params?: object) => Promise<R>) => Promise<T>) {
  const socket = new WebSocket(url)
  const stopped = Promise.withResolvers<never>()
  const ready = Promise.withResolvers<void>()
  socket.onopen = () => ready.resolve()
  socket.onerror = socket.onclose = () => stopped.reject(new Error("Chrome target left"))
  let id = 0
  const replies = new Map<number, PromiseWithResolvers<unknown>>()
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data)
    const reply = replies.get(id)
    if (error) reply?.reject(new Error(error.message))
    else reply?.resolve(result)
    replies.delete(id)
  }
  const timer = setTimeout(() => stopped.reject(new Error("No Chrome reply")), 750)
  async function call<R>(method: string, params?: object) {
    await ready.promise
    const answer = Promise.withResolvers<unknown>()
    replies.set(++id, answer)
    socket.send(JSON.stringify({ method, params, id }))
    return answer.promise as Promise<R>
  }
  try { return await Promise.race([read(call), stopped.promise]) }
  finally { clearTimeout(timer); socket.close() }
}

async function counters(url: URL): Promise<Counters> {
  return inspect(url, async call => {
    const heap = await call<Heap>("Runtime.getHeapUsage")
    const { result } = await call<{ result: { objectId: string } }>("Runtime.evaluate", {
      expression: "WebAssembly.Memory.prototype", objectGroup: "measurement",
    })
    const { objects } = await call<{ objects: { objectId: string } }>("Runtime.queryObjects", {
      prototypeObjectId: result.objectId, objectGroup: "measurement",
    })
    const lengths = await call<{ result: { value: number[] } }>("Runtime.callFunctionOn", {
      objectId: objects.objectId, returnByValue: true,
      functionDeclaration: "function() { return this.map(memory => memory.buffer.byteLength) }",
    })
    await call("Runtime.releaseObjectGroup", { objectGroup: "measurement" })
    return { heap, linearBytes: lengths.result.value }
  })
}

async function resident(endpoint: URL) {
  const { processInfo } = await inspect(endpoint, call => call<{ processInfo: Process[] }>("SystemInfo.getProcessInfo"))
  const pids = new Map(processInfo.filter(({ id }) => Number.isSafeInteger(id) && id > 0).map(({ id, type }) => [id, type]))
  if (!pids.size || !["linux", "darwin"].includes(process.platform)) return {}
  const child = Bun.spawn(["ps", "-o", "pid=,rss=", "-p", [...pids.keys()].join(",")], { stdout: "pipe", stderr: "ignore" })
  const [status, result] = await Promise.all([child.exited, new Response(child.stdout).text()])
  if (status) return {}
  const values: Record<string, number> = {}
  for (const line of result.trim().split("\n")) {
    const [pid, kib] = line.trim().split(/\s+/).map(Number)
    if (pids.has(pid) && Number.isFinite(kib)) values[pids.get(pid) + "-" + pid] = 1024 * kib
  }
  return values
}

export async function measureMemory(endpoint: URL, origin: string) {
  const start = performance.now()
  const samples: Observed[] = []
  const list = "http://" + endpoint.host + "/json/list"
  const workers = async () => {
    const targets = await (await fetch(list, { redirect: "error", signal: AbortSignal.timeout(1000) })).json() as Target[]
    return Promise.all(targets.filter(t => t.type === "worker" &&
      (t.url.startsWith(origin + "/") || t.url.startsWith("blob:" + origin + "/"))).map(async t => {
      const socket = new URL(t.webSocketDebuggerUrl)
      if (socket.host !== endpoint.host || socket.protocol !== "ws:") throw new Error("Expected local Chrome worker")
      const observed = await counters(socket).catch(() => undefined)
      return { id: t.id, url: t.url.replace(origin, ""), ...observed }
    }))
  }
  const sample = async () => {
    const atMs = Math.round(performance.now() - start)
    const [targets, rss] = await Promise.all([workers(), resident(endpoint)])
    samples.push({ atMs, workers: targets, resident: rss })
  }
  await sample()
  let ended = false
  const follow = async () => {
    while (!ended) {
      await Bun.sleep(125)
      if (!ended) await sample()
    }
  }
  const tracking = follow().then(() => undefined, error => String(error))
  return async () => {
    ended = true
    const error = await tracking
    if (error) throw new Error(error)
    await sample()
    return { samplePeriodMs: 125, perWorkerResidentBytes: null, samples }
  }
}
