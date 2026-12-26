import { runAutomationOnce } from "@sma1lboy/rove-daemon/daemon/automations/automation-runner.ts"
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
