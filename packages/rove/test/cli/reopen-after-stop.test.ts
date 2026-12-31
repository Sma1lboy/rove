import { wakeExitedTab } from "@sma1lboy/rove-api/cli/api/runtime/bot-wake.ts"
import { forgetPtyExit, recordPtyExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import { afterEach, expect, it, vi } from "vitest"
import { FakeClient, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

const LIMITED_AT = Date.parse("2026-12-31T01:00:00.000Z")
const KEY = "t1::tab-1"

afterEach(() => forgetPtyExit(KEY))

it.each([
  ["after the limit was hit keeps it closed", 60_000, "closed", 0],
  ["before the limit was hit does not count, because the session was opened again since", -60_000, "reopened", 1],
])("a session the user stopped %s", async (_when, offset, outcome, opened) => {
  const at = new Date(LIMITED_AT + offset).toISOString()
  recordPtyExit({ key: KEY, pid: 1, exit: { code: 0, signal: null, at }, reason: "owner-stop", tail: "" })
  const reviveTab = vi.fn(async () => ({ revived: true, resumed: true }))
  const runtime = stubRuntime({
    taskTabs: async () => ({ tabs: [{ id: "tab-1", kind: "engine", alive: false } as never], running: false }),
    reviveTab,
  })
  const task = taskFixture({ id: "t1" })
  const client = new FakeClient({ "task.list": () => ({ tasks: [task] }) })
  expect(await wakeExitedTab(client as never, runtime, task as never, "tab-1", true, LIMITED_AT)).toBe(outcome)
  expect(reviveTab).toHaveBeenCalledTimes(opened)
})
