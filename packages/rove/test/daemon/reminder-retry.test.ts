import { runAutomationOnce } from "@sma1lboy/rove-daemon/daemon/automations/automation-runner.ts"
import { withRoutineRunHeader } from "@sma1lboy/rove-daemon/daemon/automations/routine-prompt.ts"
import { recordRoutineResult } from "@sma1lboy/rove-daemon/daemon/automations/routine-result.ts"
import { trackDeliveryTurn } from "@sma1lboy/rove-daemon/daemon/stores/delivery-ops.ts"
import { expect, it } from "vitest"
import { NOW, automation, fakeDeps } from "./automation-runner-fixtures.ts"
import { TAB, TASK, deliveryHarness } from "./delivery-fixtures.ts"

const MIN = 60_000
const LIMIT = "Individual quota reached. Resets in 1h17m3s."

async function reminder() {
  const h = await deliveryHarness()
  const { deps } = fakeDeps({ store: h.automations })
  const { id } = await h.automations.create(
    automation({
      schedule: "0 10 31 7 *",
      eventTriggers: [{ kind: "local", filter: { event: "owner-back" } }],
      target: { kind: "existing-tab", taskId: TASK, tabId: TAB },
    }),
  )
  let now = NOW
  const wake = async (kind: "turn-failed" | "turn-complete", detail?: Parameters<typeof trackDeliveryTurn>[4]) => {
    const routine = h.automations.get(id)!
    const { id: runId } = await h.automations.recordRun({
      automationId: id,
      scheduledFor: new Date(now).toISOString(),
      status: "dispatched",
      trigger: "scheduled",
      at: new Date(now).toISOString(),
    })
    await h.deliveries.arm({ taskId: TASK, tabId: TAB, source: "routine", automationRunId: runId, promptHead: "" })
    if (kind === "turn-complete") await h.deliveries.noteTurnStart(TASK, TAB)
    await trackDeliveryTurn(h.deps, TASK, TAB, kind, detail)
    return routine
  }
  const next = () => (Date.parse(h.automations.get(id)?.nextRunAt ?? "") - NOW) / MIN
  const advance = (ms: number) => {
    now += ms
    h.advance(ms)
  }
  return { h, deps, id, wake, next, advance }
}

it("wakes a reminder that hit a limit again once the limit is over, and tells nobody", async () => {
  const r = await reminder()
  await r.wake("turn-failed", { failure: "rate_limit", note: LIMIT })
  expect(r.next()).toBe(79)
  expect(r.h.inbox.snapshot()).toEqual([])
  const early = { trigger: "event" as const, scheduledFor: NOW + 30 * MIN }
  expect(await runAutomationOnce({ ...r.deps, now: () => NOW + 30 * MIN }, r.h.automations.get(r.id)!, early)).toBe(
    "skipped_blocked",
  )
})

it("tries once more in an hour when it cannot know, then leaves it until the owner is back", async () => {
  const r = await reminder()
  await r.wake("turn-failed", { failure: "transient", note: "connection reset" })
  expect(r.next()).toBe(60)
  r.advance(60 * MIN)
  await r.wake("turn-failed", { failure: "transient", note: "connection reset" })
  expect(r.next()).toBe(60)
  expect(r.h.automations.get(r.id)?.enabled).toBe(true)
  await r.wake("turn-complete")
  expect(r.h.automations.get(r.id)?.failureStreak).toBeUndefined()
})

it("keeps a bot's own wake-ups out of the Inbox, but not a routine the owner set up", async () => {
  const r = await reminder()
  expect(withRoutineRunHeader(r.h.automations.get(r.id)!, { runNumber: 1 }, "rove api", "d-1")).not.toContain("report")
  const { deps, episodes } = fakeDeps({ store: r.h.automations })
  const inInbox = async (own: Partial<Parameters<typeof automation>[0]>) => {
    const { id } = await r.h.automations.create(automation(own))
    const run = await r.h.automations.recordRun({
      automationId: id,
      scheduledFor: new Date(NOW).toISOString(),
      status: "dispatched",
      trigger: "scheduled",
      at: new Date(NOW).toISOString(),
    })
    await recordRoutineResult(r.h.automations, deps.inbox, run, "stalled: tab state: idle", NOW)
    expect(r.h.automations.get(id)?.failureStreak?.count).toBe(1)
    return episodes.has(id)
  }
  const { schedule, eventTriggers, target } = r.h.automations.get(r.id)!
  expect(await inInbox({ schedule, eventTriggers, target })).toBe(false)
  expect(await inInbox({ tag: "bot" })).toBe(false)
  expect(await inInbox({ target })).toBe(true)
})
