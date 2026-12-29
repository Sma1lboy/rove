import { createDaemonReporter } from "@sma1lboy/rove-core/engine/hooks/daemon-reporter.ts"
import { afterEach, expect, it, vi } from "vitest"

const daemon = vi.hoisted(() => ({ connectIfRunning: vi.fn() }))
vi.mock("@sma1lboy/rove-daemon/client/daemon-process.ts", () => daemon)
afterEach(() => vi.unstubAllEnvs())

const NOW = Date.parse("2026-12-28T12:00:00Z")
const ago = (ms: number) => new Date(NOW - ms).toISOString()

it("the owner is looking at a chat when a client has it open and they acted within two minutes", async () => {
  vi.stubEnv("ROVE_TASK_ID", "bot")
  vi.stubEnv("ROVE_TAB_ID", "tab-1")
  const looking = (seen: object | null) => {
    const request = async (name: string, payload: object) => {
      expect([name, payload]).toEqual(["ui.viewers", { taskId: "bot" }])
      return seen
    }
    daemon.connectIfRunning.mockResolvedValue(seen && { request, close: () => {} })
    return createDaemonReporter("/", "claude").ownerWatching(NOW)
  }
  const here = [{ tabId: "tab-1" }]
  expect(await looking({ viewers: here, ownerActiveAt: ago(119_000) })).toBe(true)
  expect(await looking({ viewers: [{}], ownerActiveAt: ago(0) })).toBe(true)
  expect(await looking({ viewers: here, ownerActiveAt: ago(121_000) })).toBe(false)
  expect(await looking({ viewers: here })).toBe(false)
  expect(await looking({ viewers: [], ownerActiveAt: ago(0) })).toBe(false)
  expect(await looking({ viewers: [{ tabId: "tab-2" }], ownerActiveAt: ago(0) })).toBe(false)
  expect(await looking(null)).toBe(false)
})
