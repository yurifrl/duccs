import { expect, test } from "bun:test"
import { WIRE_SOCKET_PATH } from "@duck/contracts"
import { deploymentTransport } from "./index"

test("an explicit DUCCS origin carries its access token in the handshake, outside the address", () => {
  const token = crypto.randomUUID()
  expect(deploymentTransport("https://ducc.example.com/", token)).toEqual({
    url: "wss://ducc.example.com" + WIRE_SOCKET_PATH, token,
  })
  for (const hostname of ["127.0.0.1", "localhost", "[::1]"]) {
    expect(deploymentTransport("http://" + hostname + ":3000", token)).toEqual({
      url: "ws://" + hostname + ":3000" + WIRE_SOCKET_PATH, token,
    })
  }
  for (const bad of [
    "http://example.com", "http://127.0.0.1.example.com:3000", "ftp://localhost", "https://host/path",
    "https://user:password@host", "https://host/?token=second", "https://host/#page", "invalid",
  ]) expect(() => deploymentTransport(bad, token)).toThrow("DUCC_URL")
  expect(() => deploymentTransport("https://host", "")).toThrow("DUCC_TOKEN")
})
