import { afterEach, describe, expect, test } from "bun:test"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)

function counting() {
  const runs: unknown[] = []
  const h = start({
    areaOps: {
      "tab.send": {
        kind: "write",
        destructive: false,
        wraps: "test",
        async run(a) {
          runs.push(a.prompt)
          return { delivered: true }
        },
      },
    },
  })
  const post = (body: unknown, headers: Record<string, string> = AUTH) =>
    fetch(`${h.url.replace("ws://", "http://")}send`, { method: "POST", headers, body: JSON.stringify(body) })
  return { h, runs, post }
}

describe("a message posted by a page going to the background", () => {
  test("is sent once even when the socket replays it with the same key", async () => {
    const { h, runs, post } = counting()
    const res = await post({ taskId: "T1", prompt: "hi", once: "k1" })
    expect(await res.json()).toEqual({ ok: true, result: { delivered: true } })
    const client = await connect(h.url, AUTH)
    expect((await client.call("tab.send", { taskId: "T1", prompt: "hi", once: "k1" })).result).toEqual({
      delivered: true,
    })
    await client.call("tab.send", { taskId: "T1", prompt: "hi", once: "k2" })
    expect(runs).toEqual(["hi", "hi"])
  })

  test("needs the bridge token", async () => {
    const { runs, post } = counting()
    expect((await post({ taskId: "T1", prompt: "hi", once: "k3" }, {})).status).toBe(401)
    expect(runs).toEqual([])
  })
})
