import { DaemonResources } from "@sma1lboy/rove-daemon/daemon/runtime/server-resources.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it("a cleanup step that never ends is named in the log and does not hold back the ones after it", async () => {
  const log = vi.spyOn(process.stderr, "write").mockImplementation(() => true)
  const resources = new DaemonResources()
  const done: string[] = []
  resources.defer("home lease", () => void done.push("home lease"))
  for (let i = 0; i < 8; i++) resources.defer(`stuck ${i}`, () => new Promise(() => {}))
  resources.defer("socket", () => void done.push("socket"))
  const startedAt = Date.now()
  void resources.close()
  await vi.runAllTimersAsync()
  await resources.closed
  expect(done).toEqual(["socket", "home lease"])
  expect(Date.now() - startedAt).toBeLessThanOrEqual(6_000)
  expect(log.mock.calls.join("\n")).toContain("stuck 0 did not finish")
})
