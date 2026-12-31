import { createHash } from "node:crypto"
import { chmodSync } from "node:fs"
import { createConnection, createServer, type Socket } from "node:net"
import { createInterface } from "node:readline"
import type { SocketLike } from "@duck/client"
import type { ClientHub } from "@duck/core"
import { WIRE_CLOSE_GOING_AWAY } from "@duck/contracts"

/**
 * The lock's private, random channel key authenticates local frames. Only its digest
 * appears in the socket name. No launch URL or web credential is persisted.
 */
function pipeName(channel: string) {
  const name = "ducc-" + createHash("sha256").update(channel).digest("hex").slice(0, 32)
  return process.platform === "win32" ? "\\\\.\\pipe\\" + name : "/tmp/" + name + ".sock"
}

export interface WebLaunch {
  url: string
  built: boolean
  plugins: string[]
  failures: string[]
}

export async function serveLocal(
  channel: string,
  clients: ClientHub,
  launch: () => Promise<WebLaunch>,
  onEmpty?: () => void,
) {
  const sockets = new Set<Socket>()
  const server = createServer((socket) => {
    sockets.add(socket)
    socket.setTimeout(5000, () => socket.destroy())
    socket.on("error", () => socket.destroy())
    const connection = clients.attach(
      {
        send: (line) => {
          socket.write(line + "\n")
        },
        close: () => socket.destroy(),
      },
      { transport: "pipe", token: channel },
    )
    // A web launcher keeps this pipe open for its window's lifetime. It is the
    // only peer that requests the browser URL. Other peers speak normal wire frames.
    let initial = true
    const lines = createInterface({ input: socket, crlfDelay: Infinity })
    lines.on("error", () => socket.destroy())
    lines.on("line", (line) => {
      if (initial) socket.setTimeout(0)
      if (initial && line === "web " + channel) {
        lines.close()
        socket.resume()
        void launch().then(
          (info) => socket.write(JSON.stringify(info) + "\n"),
          () => socket.destroy(),
        )
        return
      }
      initial = false
      connection.receive(line)
    })
    socket.once("close", () => {
      connection.closed()
      sockets.delete(socket)
      if (!sockets.size) onEmpty?.()
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    const name = pipeName(channel)
    server.listen(name, () => {
      try {
        if (process.platform !== "win32") chmodSync(name, 0o600)
        resolve()
      } catch (error) {
        server.close()
        reject(error)
      }
    })
  })
  return {
    count: () => sockets.size,
    close() {
      server.close()
      for (const socket of sockets) socket.destroy()
    },
  }
}

export function dial(channel: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(pipeName(channel))
    socket.once("error", reject)
    socket.once("connect", () => resolve(socket))
  })
}

/** Reuse the shared client's request IDs, event handling, validation and deadlines. */
export function localSocket(socket: Socket): SocketLike {
  const link: SocketLike = {
    send: (line) => {
      socket.write(line + "\n")
    },
    close: () => socket.destroy(),
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  }
  const lines = createInterface({ input: socket, crlfDelay: Infinity })
  lines.on("error", () => socket.destroy())
  lines.on("line", (data) => link.onmessage?.({ data }))
  socket.on("error", () => link.onerror?.())
  socket.once("close", () => link.onclose?.({ code: WIRE_CLOSE_GOING_AWAY }))
  queueMicrotask(() => link.onopen?.())
  return link
}

export async function requestWeb(socket: Socket, channel: string): Promise<WebLaunch> {
  const lines = createInterface({ input: socket, crlfDelay: Infinity })
  try {
    return await new Promise<WebLaunch>((resolve, reject) => {
      lines.once("error", reject)
      lines.once("close", () => reject(new Error("DUCCS closed before opening the web app")))
      lines.once("line", (line) => {
        try {
          resolve(JSON.parse(line))
        } catch {
          reject(new Error("Invalid DUCCS launch response"))
        }
      })
      socket.write("web " + channel + "\n")
    })
  } finally {
    lines.close()
    socket.resume()
  }
}
