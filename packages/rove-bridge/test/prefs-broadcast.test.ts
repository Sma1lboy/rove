import { afterEach, describe, expect, test } from "bun:test"
import { CredentialSockets } from "../src/auth/credential-sockets.ts"
import type { OpTable } from "../src/ops/types.ts"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)

describe("prefs.set broadcast", () => {
  test("a pref change pushes prefs to other connected sockets, not back to the caller", async () => {
    const areaOps: OpTable = {
      "prefs.set": { kind: "write", destructive: false, wraps: "test", run: async () => ({ prefs: {} }) },
    }
    const h = start({ areaOps, sockets: new CredentialSockets() })
    const sender = await connect(h.url, AUTH)
    const peer = await connect(h.url, AUTH)
    const got = Promise.withResolvers<string>()
    peer.ws.addEventListener("message", (e) => {
      const msg = JSON.parse(String(e.data))
      if (msg.event === "prefs") got.resolve(msg.event)
    })
    expect((await sender.call("prefs.set", { key: "usageMaskNames", value: true })).ok).toBe(true)
    expect(await got.promise).toBe("prefs")
    expect(sender.pushes.filter((p) => p.event === "prefs")).toEqual([])
  })
})

test("a broadcast to a remote socket is compressed like every other frame it gets", () => {
  const sockets = new CredentialSockets()
  const sent: [string, boolean | undefined][] = []
  const socket = (local: boolean) => ({
    data: { credential: "c", peer: { local } },
    close() {},
    send: (frame: string, compress?: boolean) => sent.push([local ? "local" : "remote", compress]),
  })
  sockets.add(socket(false))
  sockets.add(socket(true))
  sockets.broadcast("{}")
  expect(sent).toEqual([
    ["remote", true],
    ["local", false],
  ])
})
