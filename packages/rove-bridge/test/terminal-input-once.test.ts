import { afterEach, expect, test } from "bun:test"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)

const STREAM = "T1::tab-1"
const typed = (h: ReturnType<typeof start>) =>
  h.pty.calls.filter(([name]) => name === "pty.write").map(([, payload]) => (payload as { data: string }).data)

test("keys sent again after a dropped connection are typed once", async () => {
  const h = start()
  const first = await connect(h.url, AUTH)
  await first.call("term.attach", { taskId: "T1", tabId: "tab-1" })
  await first.call("term.input", { stream: STREAM, data: "ls", from: "page-a", seq: 1 })
  await first.call("term.input", { stream: STREAM, data: "\r", from: "page-a", seq: 2 })

  const second = await connect(h.url, AUTH)
  await second.call("term.attach", { taskId: "T1", tabId: "tab-1" })
  const again = await second.call("term.input", { stream: STREAM, data: "\r", from: "page-a", seq: 2, again: true })
  const next = await second.call("term.input", { stream: STREAM, data: "pwd", from: "page-a", seq: 3, again: true })

  expect([again.ok, next.ok]).toEqual([true, true])
  expect(typed(h)).toEqual(["ls", "\r", "pwd"])
})

test("keys sent again to a bridge that never saw this page are refused, not typed", async () => {
  const h = start()
  const c = await connect(h.url, AUTH)
  await c.call("term.attach", { taskId: "T1", tabId: "tab-1" })
  const reply = await c.call("term.input", { stream: STREAM, data: "\r", from: "page-b", seq: 7, again: true })
  expect(reply.error?.code).toBe("UNCONFIRMED")
  expect(typed(h)).toEqual([])
})

test("keys refused because the terminal was not attached are typed when sent again", async () => {
  const h = start()
  const c = await connect(h.url, AUTH)
  const early = await c.call("term.input", { stream: STREAM, data: "x", from: "page-c", seq: 1 })
  expect(early.error?.code).toBe("NOT_ATTACHED")
  await c.call("term.attach", { taskId: "T1", tabId: "tab-1" })
  await c.call("term.input", { stream: STREAM, data: "x", from: "page-c", seq: 1 })
  expect(typed(h)).toEqual(["x"])
})
