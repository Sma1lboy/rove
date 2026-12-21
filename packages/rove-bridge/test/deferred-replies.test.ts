import { afterEach, describe, expect, test } from "bun:test"
import type { RoveOps } from "../src/rove-ops.ts"
import type { TasksPayload } from "../src/transport/protocol.ts"
import { AUTH, connect, fakeOps, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)

describe("replies a client can put off or skip", () => {
  test("a client that asks for archived rows later gets them apart, named by a key that moves only when they do", async () => {
    const row = (id: string, title: string) =>
      ({ id, title, activity: null }) as unknown as TasksPayload["tasks"][number]
    const h = start()
    h.setRows({ tasks: [row("L", "live")], attention: [], gates: [], archived: [row("A", "old")] })
    await h.feed.refresh()
    const c = await connect(h.url, AUTH)
    const first = (await c.call("tasks.subscribe", { patches: true, archived: "later" })).result as TasksPayload
    expect(first.archived).toBeUndefined()
    expect(first.archivedKey).toBeTruthy()
    const later = (await c.call("tasks.archived")).result as TasksPayload
    expect(later.archivedKey).toBe(first.archivedKey)
    expect(later.archived?.map((r) => r.id)).toEqual(["A"])

    h.setRows({ tasks: [row("L", "renamed")], attention: [], gates: [], archived: [row("A", "old")] })
    await h.feed.refresh()
    h.setRows({ tasks: [row("L", "renamed")], attention: [], gates: [], archived: [row("A", "new")] })
    await h.feed.refresh()
    await c.call("hello")
    const keys = c.pushes
      .filter((p) => p.event === "tasks.patch")
      .map((p) => (p.data as { archivedKey?: string }).archivedKey)
    expect(keys[0]).toBeUndefined()
    expect(keys[1]).toBeTruthy()
    expect(keys[1]).not.toBe(first.archivedKey)
    const old = (await (await connect(h.url, AUTH)).call("tasks.subscribe")).result as TasksPayload
    expect(old.archived?.map((r) => r.title)).toEqual(["new"])
    expect(old.archivedKey).toBe(keys[1])
  })

  test("a client that names the list it holds is told it is unchanged, and gets the new one once it moves", async () => {
    let name = "Claude"
    const engines = (async () => [{ id: "claude", name, enabled: true }]) as unknown as RoveOps["engines"]
    const c = await connect(start({ ops: { ...fakeOps(), engines } }).url, AUTH)
    const { replyKey } = (await c.call("engines.list")).result as { replyKey: string }
    expect((await c.call("engines.list", { known: replyKey })).result).toEqual({ unchanged: true })
    name = "Claude Code"
    const moved = (await c.call("engines.list", { known: replyKey })).result as { engines: { name: string }[] }
    expect(moved.engines[0]?.name).toBe("Claude Code")
  })
})
