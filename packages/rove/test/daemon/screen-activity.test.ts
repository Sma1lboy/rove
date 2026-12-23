import { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { describe, expect, it, vi } from "vitest"
import { startTurnStatusPoll } from "../../src/tui/ops/activity-monitor"
import { bootDaemonHarness, fakeOrchestrator } from "./harness"

describe("attached screen approval", () => {
  it("publishes a blocked-only mod screen to activity and inbox, then clears on an unmatched screen", async () => {
    const h = await bootDaemonHarness({ orchestrator: fakeOrchestrator({ getTask: () => ({ id: "task" }) }) })
    const client = h.client()
    let pane = "Allow command?"
    const states: string[] = []
    client.onChannel("engine-state", (value) => {
      if (value.tabId === "tab-1") states.push(value.state)
    })
    await client.subscribe()
    function waitForInbox(blocked: boolean): Promise<void> {
      return new Promise((resolve) => {
        const off = client.onChannel("attention.inbox", ({ items }) => {
          const needsInput = items.some((item) => item.taskId === "task" && item.state === "permission_needed")
          if (needsInput !== blocked) return
          off()
          resolve()
        })
      })
    }
    const blocked = waitForInbox(true)
    const stop = startTurnStatusPoll(
      {
        detector: { supportsCompletionMarkers: () => false, latestActivityInFile: async () => null },
        session: () => null,
        screenManifest: { rules: [{ state: "blocked", all: ["Allow command?"] }] },
      },
      {
        sessionAttached: async () => true,
        capturePane: async () => pane,
        setTurnState: async () => {},
        setScreenBlocked: async (blocked) => {
          await client.request("engine.reportEvent", { source: "screen", taskId: "task", tabId: "tab-1", blocked })
        },
      },
    )
    try {
      await blocked
      expect(states.at(-1)).toBe("permission_needed")
      expect(await client.request("attention.list", {})).toMatchObject({
        items: [{ taskId: "task", state: "permission_needed" }],
      })
      const cleared = waitForInbox(false)
      pane = "Approved. Working..."
      await cleared
      expect(states.at(-1)).toBe("idle")
      expect(await client.request("attention.list", {})).toMatchObject({ items: [] })
      await expect(
        client.request("engine.reportEvent", { source: "screen", taskId: "task", tabId: "tab-1", blocked: "yes" }),
      ).rejects.toThrow("boolean")
    } finally {
      stop()
      await h.close()
    }
  })

  it("keeps observations current behind a screen claim and only ends a hook wait it has seen", () => {
    const registry = new DaemonActivityRegistry(new DaemonEventBus())
    try {
      registry.observeTab("task", "tab", "rest")
      expect(registry.reportScreen("task", "tab", true)).toBe(true)
      registry.observeTab("task", "tab", "working")
      expect(registry.debugSnapshot().tabs.task?.tab).toMatchObject({ state: "permission_needed", source: "screen" })
      expect(registry.reportScreen("task", "tab", true)).toBe(false)
      registry.reportScreen("task", "tab", false)
      expect(registry.debugSnapshot().tabs.task?.tab).toMatchObject({ state: "running", source: "observed" })
      registry.observeTab("task", "tab", "rest")
      expect(registry.debugSnapshot().tabs.task?.tab.state).toBe("idle")
      const hookOwned = (["awaiting-input", "turn-complete"] as const).map((kind) => {
        registry.report("task", kind, undefined, "tab", undefined, "claude")
        const before = registry.debugSnapshot()
        const accepted = [registry.reportScreen("task", "tab", true), registry.reportScreen("task", "tab", false)]
        return { kind, accepted, unchanged: JSON.stringify(registry.debugSnapshot()) === JSON.stringify(before) }
      })
      expect(hookOwned).toEqual([
        { kind: "awaiting-input", accepted: [false, true], unchanged: false },
        { kind: "turn-complete", accepted: [false, false], unchanged: true },
      ])
      registry.report("task", "awaiting-input", undefined, "tab")
      expect(registry.reportScreen("task", "tab", false)).toBe(false)
      expect(registry.stateOf("task", "tab")).toBe("permission_needed")
    } finally {
      registry.close()
    }
  })

  it("blocks a hook-running tab until the screen clears or a newer hook reports", () => {
    const registry = new DaemonActivityRegistry(new DaemonEventBus())
    const state = () => registry.stateOf("task", "tab")
    try {
      registry.report("task", "turn-start", undefined, "tab", { id: "s1" }, "pi")
      expect(registry.reportScreen("task", "tab", true)).toBe(true)
      registry.observeTab("task", "tab", "rest", { correctHookRunningAfterMs: 0 })
      expect(state()).toBe("permission_needed")
      expect(registry.reportScreen("task", "tab", false)).toBe(true)
      expect(state()).toBe("running")

      registry.reportScreen("task", "tab", true)
      registry.report("task", "turn-start", undefined, "tab")
      expect(state()).toBe("running")
      registry.reportScreen("task", "tab", true)
      registry.report("task", "turn-complete", undefined, "tab")
      expect(state()).toBe("turn_complete")
    } finally {
      registry.close()
    }
  })

  it("holds a blocked running claim past its lapse and lapses it again once cleared", async () => {
    vi.useFakeTimers()
    const registry = new DaemonActivityRegistry(new DaemonEventBus(), 1_000)
    try {
      registry.report("task", "turn-start", undefined, "tab")
      registry.reportScreen("task", "tab", true)
      await vi.advanceTimersByTimeAsync(5_000)
      expect(registry.stateOf("task", "tab")).toBe("permission_needed")
      registry.reportScreen("task", "tab", false)
      await vi.advanceTimersByTimeAsync(1_000)
      expect(registry.stateOf("task", "tab")).toBeUndefined()
    } finally {
      registry.close()
      vi.useRealTimers()
    }
  })
})
