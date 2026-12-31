import { CODING_LIMITS } from "@duck/contracts"
import { LSPClient, Workspace, type WorkspaceFile } from "@codemirror/lsp-client"
import { ChangeSet, Text } from "@codemirror/state"
import type { EditorView } from "@codemirror/view"
import { createClangdLanguageServer } from "@wasm-idle/lsp/clangd"
import { localBase, worker } from "./browser/assets"
import { installedTool } from "./browser/compilers"
import { clangLanguage, standards } from "./browser/clang"
import { project, uri, workspace, type BrowserInput } from "./browser/project"

export type Method = "completion" | "hover" | "definition" | "references" | "diagnostics"
export interface Position { line: number; character: number }
interface Diagnostic { message: string; range: { start: Position; end: Position }; severity?: number }
interface Publication { uri: string; version?: number; diagnostics: Diagnostic[] }

const doc = (source: string) => Text.of(source.split(/\r?\n/))

/** Captured buffers remain open even after their views unmount. Only the client sends LSP notifications. */
export class ProjectWorkspace extends Workspace {
  private views = new Map<string, EditorView>()
  private pending = new Map<string, Text>()
  readonly files: WorkspaceFile[]

  constructor(client: LSPClient, input: BrowserInput) {
    super(client)
    this.files = input.files.map(({ path, content }) => ({
      uri: uri(path), languageId: input.language, doc: doc(content), version: 1,
      getView: () => this.views.get(uri(path)) ?? null,
    }))
  }

  openFile(path: string, _language: string, view: EditorView) {
    if (!this.getFile(path)) throw new Error("File is outside the selected input")
    this.views.set(path, view)
  }

  closeFile(path: string, view: EditorView) {
    if (this.views.get(path) === view) this.views.delete(path)
  }

  replace(path: string, content: string) {
    const file = this.getFile(path)
    if (!file) throw new Error("File is outside the selected input")
    this.pending.set(path, doc(content))
    this.client.sync()
    return file
  }

  syncFiles() {
    const changes = this.files.flatMap(file => {
      const next = this.pending.get(file.uri)
      const prevDoc = file.doc
      if (!next || next.eq(prevDoc)) return []
      file.version++
      file.doc = next
      return [{ file, prevDoc, changes: ChangeSet.of({ from: 0, to: prevDoc.length, insert: next }, prevDoc.length) }]
    })
    this.pending.clear()
    return changes
  }
}

async function clangd(base: URL, input: BrowserInput, control: AbortController) {
  const { signal } = control
  const root = new URL("tools/", localBase(base))
  const { loader, integrity } = await installedTool(root, "clangd", signal)
  return createClangdLanguageServer({
    rootUrl: root.href, persistentCache: false, cpp: { loader, integrity },
    workspaceFiles: input.files, compileProfile: { ...standards, sourceLanguage: clangLanguage(input.language) },
    createWorker: () => worker(base, "clangd"), signal, requestTimeoutMs: CODING_LIMITS.semanticMs,
    onStatus: status => { if (status.state === "error") control.abort(new Error(status.message)) },
  })
}

async function zls(base: URL, input: BrowserInput, control: AbortController) {
  const { BrowserMessageReader, BrowserMessageWriter } = await import("vscode-jsonrpc/browser")
  control.signal.throwIfAborted()
  const instance = worker(base, "zls")
  instance.onerror = event => control.abort(new Error(event.message || "ZLS failed"))
  instance.onmessageerror = () => control.abort(new Error("ZLS message failed"))
  const reader = new BrowserMessageReader(instance)
  const writer = new BrowserMessageWriter(instance)
  instance.postMessage(input.files)
  return {
    transport: { reader, writer },
    dispose() {
      reader.dispose()
      writer.dispose()
      instance.terminate()
    },
  }
}

const servers = { c: clangd, cpp: clangd, zig: zls, rust: undefined }

/** Low-level LSP access for the provider and compatibility checks. Callers
 * receiving project evidence always go through the filtered session below. */
export async function connect(base: URL, input: BrowserInput, control: AbortController, openFiles?: ReadonlySet<string>) {
  const start = servers[input.language]
  if (!start) throw new Error("No verified language server for this browser profile")
  const { signal } = control
  const fail = (error: Error) => control.abort(error)
  const server = await start(base, input, control)
  if (signal.aborted) { server.dispose(); signal.throwIfAborted() }
  const { reader, writer } = server.transport
  const publications = new Map<string, Publication>()
  const events = new EventTarget()
  let buffers!: ProjectWorkspace
  const client = new LSPClient({
    rootUri: workspace, timeout: CODING_LIMITS.semanticMs,
    workspace: owner => buffers = new ProjectWorkspace(owner, !openFiles ? input : {
      ...input, files: input.files.filter(file => file.path === input.entry || openFiles.has(file.path)),
    }),
    extensions: [{ clientCapabilities: {
      general: { positionEncodings: ["utf-16"] },
      textDocument: { publishDiagnostics: { versionSupport: true } },
    } }],
    notificationHandlers: {
      "textDocument/publishDiagnostics": (_, message: Publication) => {
        const file = buffers.getFile(message.uri)
        if (file && message.version === file.version) {
          publications.set(message.uri, message)
          events.dispatchEvent(new Event(message.uri))
        }
        return true
      },
    },
  })
  const subscribers = new Set<(message: string) => void>()
  const subscription = reader.listen(message => {
    for (const notify of subscribers) notify(JSON.stringify(message))
  })
  reader.onError(fail)
  reader.onClose(() => fail(new Error("Language worker closed")))
  signal.addEventListener("abort", () => {
    subscription.dispose()
    client.disconnect()
    server.dispose()
  }, { once: true })
  client.connect({
    send: message => { void writer.write(JSON.parse(message)).catch(fail) },
    subscribe: listener => subscribers.add(listener),
    unsubscribe: listener => subscribers.delete(listener),
  })
  await client.initializing
  if ((client.serverCapabilities?.positionEncoding ?? "utf-16") !== "utf-16")
    throw new Error("The server did not negotiate UTF-16 positions")

  return async (source: string, method: Method, position: Position, deadline: AbortSignal) => {
    deadline.throwIfAborted()
    const file = buffers.replace(uri(input.entry), source)
    const version = file.version
    const line = file.doc.line(position.line + 1)
    if (!Number.isInteger(position.character) || position.character < 0 || position.character > line.length)
      throw new Error("Position outside the requested document")
    const params = {
      textDocument: { uri: file.uri }, position,
      ...(method === "references" ? { context: { includeDeclaration: true } } : {}),
    }
    const cancel = () => client.cancelRequest(params)
    deadline.addEventListener("abort", cancel, { once: true })
    try {
      let result: unknown
      if (method === "diagnostics") {
        if (publications.get(file.uri)?.version !== version)
          await withCancellation(new Promise<void>(resolve =>
            events.addEventListener(file.uri, () => resolve(), { once: true, signal: deadline })), deadline)
        result = publications.get(file.uri)?.diagnostics
      } else {
        result = await withCancellation(client.request("textDocument/" + method, params), deadline)
      }
      deadline.throwIfAborted()
      if (version !== file.version) throw new Error("Stale document version")
      return result
    } finally {
      deadline.removeEventListener("abort", cancel)
    }
  }
}

function withCancellation<T>(value: Promise<T>, signal: AbortSignal) {
  signal.throwIfAborted()
  const pending = Promise.withResolvers<T>()
  const cancel = () => pending.reject(signal.reason)
  signal.addEventListener("abort", cancel, { once: true })
  value.then(pending.resolve, pending.reject)
  return pending.promise.finally(() => signal.removeEventListener("abort", cancel))
}

function start(base: URL, input: BrowserInput) {
  const control = new AbortController()
  const ready = connect(base, input, control).catch(error => {
    control.abort(error)
    throw error
  })
  return { control, ready }
}

export function languageSession(base: URL) {
  let active: ReturnType<typeof start> | undefined
  let key = ""
  let failures = 0
  const dispose = () => {
    active?.control.abort(new Error("Language session superseded"))
    active = undefined
  }
  const query = async (input: BrowserInput, method: Method, position: Position, signal?: AbortSignal) => {
    signal?.throwIfAborted()
    const { entry, dependencies, snapshot } = project(input)
    if (input.language === "zig" && method === "diagnostics")
      throw new Error("ZLS diagnostics are unversioned. Use the compiler check for this input.")
    if (method === "completion" && input.language === "cpp" &&
        input.files.some(file => /^\s*#\s*include\s*<vector>/m.test(file.content)))
      throw new Error("Standard-library vector completion is unavailable in this clangd release")
    // clangd 1.8.0 keeps stale declarations on a header edit, even after didClose/didOpen.
    const identity = JSON.stringify([snapshot.language, snapshot.entry, dependencies])
    if (key !== identity) {
      dispose()
      failures = 0
      key = identity
    }
    if (active?.control.signal.aborted) {
      if (++failures > 1) throw new Error("Restart the language server before retrying")
      dispose()
    }
    active ??= start(base, snapshot)
    const generation = active
    const deadline = AbortSignal.any([generation.control.signal, AbortSignal.timeout(CODING_LIMITS.semanticMs), ...(signal ? [signal] : [])])
    const request = await withCancellation(generation.ready, deadline)
    const result = await request(entry.content, method, position, deadline)
    if (method === "definition" || method === "references") {
      const known = new Set(snapshot.files.map(file => uri(file.path)))
      for (const location of result == null ? [] : Array.isArray(result) ? result : [result]) {
        if (!known.has(location.uri ?? location.targetUri)) throw new Error("Location is outside the selected project")
      }
    }
    return result
  }
  return { query, dispose }
}
