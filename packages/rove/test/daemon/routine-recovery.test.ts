import { runAutomationOnce } from "@sma1lboy/rove-daemon/daemon/automations/automation-runner.ts"
import { reportDelivery, trackDeliveryTurn } from "@sma1lboy/rove-daemon/daemon/stores/delivery-ops.ts"
import { expect, it } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"
import { NOW, automation, fakeDeps } from "./automation-runner-fixtures.ts"
import { TAB, TASK, deliveryHarness as harness } from "./delivery-fixtures.ts"
it("counts missing routine turns once, backs off across restarts and pauses with one notice", async () => {
  const h = await harness()
  const { deps } = fakeDeps({ store: h.automations })
  const a = await h.automations.create(automation({ schedule: "*/5 * * * *" }))
  const notices: unknown[] = []
  h.bus.onPublish((e) => {
    if (e.channel === "notice.event") notices.push(e.payload)
  })
  for (const minutes of [0, 5, 20, 80]) {
    const now = NOW + minutes * 60000
    await runAutomationOnce(
      { ...deps, now: () => now, deliveries: h.deliveries, inbox: h.inbox },
      h.automations.get(a.id)!,
      { trigger: "scheduled", scheduledFor: now },
    )
    await trackDeliveryTurn(h.deps, TASK, TAB, "turn-failed", { note: "offline" })
    await h.automations.init()
    expect(h.inbox.snapshot()).toHaveLength(1)
    if (minutes === 20) {
      const early = NOW + 40 * 60000
      expect(
        await runAutomationOnce({ ...deps, now: () => early }, h.automations.get(a.id)!, {
          trigger: "scheduled",
          scheduledFor: early,
        }),
      ).toBe("skipped_blocked")
      expect(h.automations.runsFor(a.id)).toHaveLength(3)
    }
    if (minutes === 5) {
      expect(h.inbox.snapshot()[0]?.detail?.routine?.name).toContain("×2")
      expect(h.automations.get(a.id)?.nextRunAt).toBe(new Date(NOW + 20 * 60000).toISOString())
    }
    h.advance((minutes === 0 ? 5 : minutes === 5 ? 15 : 60) * 60000)
  }
  expect(h.automations.get(a.id)?.enabled).toBe(false)
  expect(notices).toMatchObject([{ kind: "error", body: expect.stringContaining("offline") }])
  await h.automations.update(a.id, { enabled: true })
  expect(h.automations.get(a.id)?.failureStreak).toBeUndefined()
})

it("advances through quota and startup failures, then returns to the preferred engine", async () => {
  const h = await harness()
  const { deps, created } = fakeDeps({
    store: h.automations,
    start: async () => (created.length === 2 ? { started: false, error: "engine unavailable" } : { started: true }),
  })
  const a = await h.automations.create(
    automation({
      vendor: "codex",
      model: "astra",
      modelEffort: "ultra",
      engineFallback: "codex:astra,claude:sonnet,antigravity",
    }),
  )
  const notices: string[] = []
  const { inheritedEffort } = daemonRuntime
  const runtime = { ...deps.runtime, getPersistedString: () => "kimi,claude", inheritedEffort }
  const inbox = {
    ...deps.inbox,
    notifyEngineSwitch: (_name: string, engine: string, reason: string) => notices.push([engine, reason].join(" ")),
  }
  const fire = async (minutes: number) => {
    await h.automations.init()
    const now = NOW + minutes * 60000
    return await runAutomationOnce(
      { ...deps, runtime, inbox, deliveries: h.deliveries, now: () => now },
      h.automations.get(a.id)!,
      { trigger: "scheduled", scheduledFor: now },
    )
  }
  expect(await fire(0)).toBe("dispatched")
  await trackDeliveryTurn(h.deps, TASK, TAB, "turn-failed", {
    failure: "rate_limit",
    note: "Individual quota reached. Resets in 30m.",
  })
  expect(h.inbox.snapshot()).toEqual([])
  h.advance(300000)
  expect(await fire(5)).toBe("dispatch_failed")
  expect(await fire(10)).toBe("dispatched")
  expect(await fire(15)).toBe("dispatched")
  expect(await fire(30)).toBe("dispatched")
  expect(created).toMatchObject([
    { vendor: "codex", model: "astra", modelEffort: "ultra" },
    { vendor: "claude", model: "sonnet", modelEffort: "max" },
    { vendor: "antigravity", modelEffort: "max" },
    { vendor: "antigravity", modelEffort: "max" },
    { vendor: "codex", model: "astra", modelEffort: "ultra" },
  ])
  expect(h.automations.runsFor(a.id).map((r) => [r.engine, r.engineModel, r.engineSwitch])).toEqual([
    ["codex", "astra", "recovered"],
    ["antigravity", undefined, undefined],
    ["antigravity", undefined, "startup"],
    ["claude", "sonnet", "quota"],
    ["codex", "astra", undefined],
  ])
  expect(notices).toEqual(["claude:sonnet quota", "antigravity startup", "codex:astra recovered"])
})

it("uses the global list, respects opt-out and clears backoff only after a successful report", async () => {
  const h = await harness()
  const { deps, created } = fakeDeps({ store: h.automations })
  const a = await h.automations.create(automation({ schedule: "*/5 * * * *" }))
  const runtime = { ...deps.runtime, getPersistedString: () => "codex:astra,claude" }
  const fire = () =>
    runAutomationOnce({ ...deps, runtime, deliveries: h.deliveries }, h.automations.get(a.id)!, {
      trigger: "manual",
      scheduledFor: NOW,
    })
  await fire()
  expect(created[0]).toMatchObject({ vendor: "codex", model: "astra" })
  await trackDeliveryTurn(h.deps, TASK, TAB, "turn-failed", { note: "offline" })
  await h.automations.update(a.id, { engineFallback: "" })
  await fire()
  expect(created[1]).not.toHaveProperty("vendor")
  expect(h.automations.get(a.id)?.failureStreak?.count).toBe(1)
  await reportDelivery(h.deps, h.automations.runsFor(a.id)[0]!.deliveryId!, { outcome: "done", summary: "fixed" })
  expect(h.automations.get(a.id)?.failureStreak).toBeUndefined()
  expect(h.inbox.snapshot()).toEqual([])
})

it("keeps the configured engine when the global queue is malformed", async () => {
  const h = await harness()
  const { deps, created } = fakeDeps({ store: h.automations })
  const a = await h.automations.create(automation({ vendor: "codex" }))
  const runtime = { ...deps.runtime, getPersistedString: () => "codex,claude," }
  expect(await runAutomationOnce({ ...deps, runtime }, a, { trigger: "scheduled", scheduledFor: NOW })).toBe(
    "dispatched",
  )
  expect(created[0]).toMatchObject({ vendor: "codex" })
})
