import { describe, expect, test } from "bun:test"

import { WIRE_SOCKET_PATH } from "@duck/contracts"

import { readLaunch } from "@duck/client"

/**
 * What the launch URL says about reaching the core (§11): the address the app
 * and its socket answer on, and the second origin published pages answer on —
 * a page is framed from there, never from the app's own (§6).
 */
describe("readLaunch", () => {
  test("reads the socket, the token and the origin pages live on", () => {
    const launch = readLaunch("http://127.0.0.1:51234/?token=a1b2c3&pages=http%3A%2F%2F127.0.0.1%3A51235")

    expect(launch.token).toBe("a1b2c3")
    expect(launch.socketUrl).toBe(`ws://127.0.0.1:51234${WIRE_SOCKET_PATH}`)
    expect(launch.pagesOrigin).toBe("http://127.0.0.1:51235")
    expect(launch.mock).toBe(false)
  })

  test("names no pages origin when the URL carries none, rather than the app's own", () => {
    const launch = readLaunch("http://127.0.0.1:51234/?token=a1b2c3")
    expect(launch.pagesOrigin).toBeUndefined()
  })

  test("a look with no token is the mock transport, with no pages of its own", () => {
    const launch = readLaunch("http://127.0.0.1:5173/")
    expect(launch.mock).toBe(true)
    expect(launch.pagesOrigin).toBeUndefined()
  })
})
