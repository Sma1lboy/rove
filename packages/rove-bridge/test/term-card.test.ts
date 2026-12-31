import { afterEach, expect, test } from "bun:test"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)

const stream = "T1::tab-1"

test("a press on a card needs an attached terminal and the card's id, and types nothing without the card", async () => {
  const h = start()
  const c = await connect(h.url, AUTH)
  expect((await c.call("term.card", { stream, keys: "\r", id: "q-1" })).error?.code).toBe("NOT_ATTACHED")
  await c.call("term.attach", { taskId: "T1", tabId: "tab-1" })
  expect((await c.call("term.card", { stream, keys: "\r" })).error?.code).toBe("BAD_ARGS")
  expect(await c.call("term.card", { stream, protocol: "claude" })).toMatchObject({ ok: true, result: { id: null } })
  const late = await c.call("term.card", { stream, protocol: "claude", keys: "\r", id: "q-1" })
  expect(late).toMatchObject({ ok: true, result: { pressed: false, id: null } })
  expect(h.pty.calls.filter(([name]) => name.startsWith("pty.write"))).toEqual([])
})
