import { afterReopening } from "@sma1lboy/rove-daemon/daemon/runtime/after-reopening.ts"
import type { DaemonRuntimeAdapter } from "@sma1lboy/rove-daemon/daemon/runtime/runtime.ts"
import { TabsStore } from "@sma1lboy/rove-daemon/daemon/stores/tabs-store.ts"
import { expect, it, vi } from "vitest"

it("holds what the daemon itself sends until the session's restart is over", async () => {
  const tabs = new TabsStore(undefined, { publish: () => {} })
  tabs.apply("t1", [{ op: "open", row: { id: "tab-1", kind: "engine", title: null } } as never])
  tabs.apply("t1", [{ op: "patch", id: "tab-1", set: { reopening: Date.now() } }])
  const deliver = vi.fn(async () => ({ outcome: "delivered", tabId: "tab-1" }))
  const runtime = afterReopening(
    { currentVersion: "1", deliverPromptToLiveEngineTabDetailed: deliver } as unknown as DaemonRuntimeAdapter,
    () => tabs,
  )
  expect(runtime.currentVersion).toBe("1")
  const target = { id: "t1", tabId: "tab-1", worktreePath: "/" }
  const sent = runtime.deliverPromptToLiveEngineTabDetailed(target, "the answer")
  await new Promise((resolve) => setImmediate(resolve))
  expect(deliver).not.toHaveBeenCalled()
  tabs.apply("t1", [{ op: "patch", id: "tab-1", unset: ["reopening"] }])
  expect(await sent).toMatchObject({ outcome: "delivered" })
  expect(deliver).toHaveBeenCalledWith(target, "the answer")
})
