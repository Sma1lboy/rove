import { existsSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { runAutomationOnce, sweepAutomations } from "@sma1lboy/rove-daemon/daemon/automations/automation-runner.ts"
import type { DaemonTask } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { reportDelivery, trackDeliveryTurn } from "@sma1lboy/rove-daemon/daemon/stores/delivery-ops.ts"
import { describe, expect, it, vi } from "vitest"
import { NOW, automation, fakeDeps, tempStore } from "./automation-runner-fixtures.ts"
import { TAB, TASK, deliveryHarness } from "./delivery-fixtures.ts"

const MIN = 60_000
const iso = (minutes: number) => new Date(NOW + minutes * MIN).toISOString()

describe("Run now leaves the schedule alone", () => {
  it("a failed test run does not move or block the scheduled run that follows", async () => {
    let clock = NOW
    const store = await tempStore(() => clock)
    let signedIn = false
    const { deps } = fakeDeps({
      store,
      start: async () => (signedIn ? { started: true } : { started: false, error: "not signed in" }),
    })
    const at = { ...deps, now: () => clock }
    const { id } = await store.create(automation({ schedule: "3 10 * * *" }))
    expect(await runAutomationOnce(at, store.get(id)!, { scheduledFor: clock, trigger: "manual" })).toBe(
      "dispatch_failed",
    )
    expect(store.get(id)).toMatchObject({ nextRunAt: iso(3), failureStreak: { count: 1 } })
    signedIn = true
    clock += 3 * MIN
    await sweepAutomations(at)
    expect(store.runsFor(id)[0]).toMatchObject({ trigger: "scheduled", status: "dispatched" })
  })

  it("a failed test run keeps the wait an automatic failure has set", async () => {
    const store = await tempStore()
    const { deps } = fakeDeps({ store, start: async () => ({ started: false, error: "offline" }) })
    const { id } = await store.create(automation({ schedule: "*/5 * * * *" }))
    for (const trigger of ["scheduled", "manual"] as const)
      await runAutomationOnce(deps, store.get(id)!, { scheduledFor: NOW, trigger })
    expect(store.get(id)).toMatchObject({ nextRunAt: iso(5), failureStreak: { count: 2, retryAt: iso(5) } })
  })

  it("a reminder tried by hand still comes at its own time", async () => {
    const h = await deliveryHarness()
    const { deps } = fakeDeps({ store: h.automations })
    const { id, schedule, nextRunAt } = await h.automations.create(
      automation({
        schedule: "0 9 1 8 *",
        eventTriggers: [{ kind: "local", filter: { event: "owner-back" } }],
        target: { kind: "existing-tab", taskId: TASK, tabId: TAB },
      }),
    )
    await runAutomationOnce(deps, h.automations.get(id)!, { scheduledFor: NOW, trigger: "manual" })
    expect(h.automations.runsFor(id)[0]?.status).toBe("skipped_unavailable")
    expect(h.automations.get(id)).toMatchObject({ schedule, nextRunAt })
  })
})

it("a good report that arrives when the next run is due does not swallow that run", async () => {
  const h = await deliveryHarness()
  let clock = NOW
  const advance = (ms: number) => {
    clock += ms
    h.advance(ms)
  }
  const { deps, prompts } = fakeDeps({ store: h.automations })
  const at = { ...deps, deliveries: h.deliveries, now: () => clock }
  const { id } = await h.automations.create(automation({ schedule: "0 * * * *" }))
  await runAutomationOnce(at, h.automations.get(id)!, { scheduledFor: NOW, trigger: "scheduled" })
  await trackDeliveryTurn(h.deps, TASK, TAB, "turn-failed", { note: "offline" })
  advance(60 * MIN)
  await sweepAutomations(at)
  advance(60 * MIN + 20_000)
  const running = h.automations.runsFor(id)[0]!
  await reportDelivery(h.deps, running.deliveryId!, { outcome: "done", summary: "ok" })
  expect(h.automations.get(id)?.failureStreak).toBeUndefined()
  advance(20_000)
  await sweepAutomations(at)
  expect(prompts).toHaveLength(3)
  expect(h.automations.runsFor(id)[0]?.scheduledFor).toBe(iso(120))
  expect(h.automations.get(id)?.nextRunAt).toBe(iso(180))
})

describe("two events close together", () => {
  const event = (n: number) => ({ name: "issues", action: "opened", summary: `issues.opened o/r#${n}` })

  it("both reach an agent, though the first run writes to the routine during the second one's precheck", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-two-events-"))
    const [entered, release] = [join(dir, "entered"), join(dir, "release")]
    const store = await tempStore()
    const { deps, prompts } = fakeDeps({ store })
    const runtime = { ...deps.runtime, getPersistedString: () => "claude,codex" }
    const fire = (n: number) =>
      runAutomationOnce({ ...deps, runtime }, store.get(id)!, { scheduledFor: NOW, trigger: "event", event: event(n) })
    const command = `case "$ROVE_EVENT_SUMMARY" in *2) touch '${entered}'; while [ ! -f '${release}' ]; do sleep 0.01; done;; esac`
    const { id } = await store.create(
      automation({ eventTriggers: [{ kind: "issue_opened" }], precheck: { command, timeoutSeconds: 30 } }),
    )
    const second = fire(2)
    try {
      await vi.waitFor(() => expect(existsSync(entered)).toBe(true), { timeout: 15_000, interval: 50 })
      expect(await fire(1)).toBe("dispatched")
    } finally {
      writeFileSync(release, "go")
    }
    expect(await second).toBe("dispatched")
    expect(prompts).toHaveLength(2)
  })

  it("share the one standing session that the first of them creates", async () => {
    const store = await tempStore()
    const tasks: Record<string, DaemonTask> = {}
    const { promise: started, resolve: start } = Promise.withResolvers<void>()
    const { deps, delivered } = fakeDeps({
      store,
      tasks,
      createTask: async () => {
        const id = `task-${Object.keys(tasks).length + 1}`
        tasks[id] = { id, worktreePath: "/wt" } as DaemonTask
        return tasks[id]
      },
      start: async () => {
        await started
        return { started: true }
      },
    })
    const a = await store.create(automation({ eventTriggers: [{ kind: "issue_opened" }], persistentSession: true }))
    const runs = [1, 2].map((n) => runAutomationOnce(deps, a, { scheduledFor: NOW, trigger: "event", event: event(n) }))
    await vi.waitFor(() => expect(Object.keys(tasks)).toHaveLength(1))
    start()
    expect(await Promise.all(runs)).toEqual(["dispatched", "dispatched"])
    expect(Object.keys(tasks)).toEqual(["task-1"])
    expect(delivered).toHaveLength(1)
    expect(store.get(a.id)?.sessionTaskId).toBe("task-1")
  })
})
