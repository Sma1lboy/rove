import { afterEach, expect, test } from "bun:test"
import { AUTH, connect, fakeOps, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)

test("a tab being reopened is never given a bare shell, even while its row still reads alive", async () => {
  const rowStatus = { current: () => ({ T1: { tabs: { "tab-9": { alive: true } } } }), setViewing() {} }
  const h = start({ ops: { ...fakeOps(), reopening: () => true }, rowStatus } as never)
  const c = await connect(h.url, AUTH)
  expect((await c.call("term.attach", { taskId: "T1", tabId: "tab-9" })).error?.code).toBe("TAB_NOT_LIVE")
  expect(h.pty.calls.some(([n]) => n === "pty.open")).toBe(false)
})
