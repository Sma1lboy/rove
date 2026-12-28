import type { AutomationRun } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { Delivery } from "@sma1lboy/rove-daemon/daemon/contracts/delivery-contracts.ts"
import { lastRoutineFailure, withDeliveryReport } from "@sma1lboy/rove-daemon/daemon/stores/delivery-ops.ts"
import { describe, expect, it } from "vitest"

const run = (n: number, fields: Partial<AutomationRun>): AutomationRun => ({
  id: `r${n}`,
  automationId: "a",
  runNumber: n,
  scheduledFor: `2026-11-01T0${n}:00:00.000Z`,
  at: `2026-11-01T0${n}:00:01.000Z`,
  trigger: "scheduled",
  status: "dispatched",
  ...fields,
})

const deliveries = (byId: Record<string, Partial<Delivery>>) => ({
  get: (id: string) => byId[id] as Delivery | undefined,
})

describe("lastRoutineFailure", () => {
  it("a precheck skip or a busy skip is not a failure", () => {
    const runs = [
      run(3, { status: "skipped_precheck", error: "precheck exited 1" }),
      run(2, { status: "skipped_blocked", blocked: { run: false, reason: "busy" }, error: "busy" }),
    ]
    expect(lastRoutineFailure(runs, deliveries({}))).toBeUndefined()
  })

  it("names the newest failure behind later quiet runs", () => {
    const runs = [
      run(4, { status: "skipped_precheck", error: "precheck exited 1" }),
      run(3, { deliveryId: "d-3" }),
      run(2, { status: "dispatch_failed", error: "target engine exited" }),
    ]
    const failed = deliveries({
      "d-3": { missing: { cause: "transient-failure", note: "Unable to connect", at: "2026-11-01T03:05:00.000Z" } },
    })
    expect(lastRoutineFailure(runs, failed)).toEqual({
      at: "2026-11-01T03:05:00.000Z",
      reason: "transient-failure: Unable to connect",
      cause: "transient-failure",
    })
    expect(lastRoutineFailure(runs.slice(2), failed)).toEqual({ at: runs[2]?.at, reason: "target engine exited" })
  })

  it("a run that reported back, or a script that passed, ends an older failure", () => {
    const failed = run(1, { status: "script_failed", error: "script exited 1" })
    const reported = deliveries({
      "d-2": {
        report: { outcome: "done", summary: "3 packages behind", evidence: [], at: "2026-11-01T02:09:00.000Z" },
      },
    })
    expect(lastRoutineFailure([run(2, { deliveryId: "d-2" }), failed], reported)).toBeUndefined()
    expect(lastRoutineFailure([run(2, { status: "ran" }), failed], deliveries({}))).toBeUndefined()
    expect(lastRoutineFailure([run(2, { deliveryId: "d-9" }), failed], deliveries({}))?.reason).toBe("script exited 1")
  })

  it("a run that went 10 minutes without reporting names why and which session to open", () => {
    const silent = deliveries({
      "d-4": { missing: { cause: "stalled", note: "tab state: idle", at: "2026-11-01T04:11:00.000Z" } },
    })
    expect(lastRoutineFailure([run(4, { deliveryId: "d-4", taskId: "T1", tabId: "tab-1" })], silent)).toEqual({
      at: "2026-11-01T04:11:00.000Z",
      reason: "stalled: tab state: idle",
      cause: "stalled",
      taskId: "T1",
      tabId: "tab-1",
    })
  })

  it("a turn that ended without a report, or a reply sent with routine-respond, ends an older failure", () => {
    const failed = run(1, { status: "script_failed", error: "script exited 1" })
    const quiet = deliveries({ "d-2": { status: "quiet" } })
    expect(lastRoutineFailure([run(2, { deliveryId: "d-2" }), failed], quiet)).toBeUndefined()
    const replied = run(2, { response: { text: "all green", at: "2026-11-01T02:09:00.000Z" } })
    expect(lastRoutineFailure([replied, failed], deliveries({}))).toBeUndefined()
  })

  it("a firing held on an unreported tick is one", () => {
    const held = run(1, {
      status: "skipped_blocked",
      blocked: { run: false, reason: "report-missing" },
      error: "report-missing: d-2 ended without a report (turn-failed)",
    })
    expect(lastRoutineFailure([held], deliveries({}))?.reason).toContain("report-missing")
  })
})

describe("withDeliveryReport", () => {
  it("a run that never reported back says why itself, and one that reported says nothing of it", () => {
    const store = deliveries({
      "d-1": {
        status: "missing",
        missing: { cause: "turn-failed", note: "Not logged in · Please run /login", at: "2026-11-01T01:02:00.000Z" },
      },
      "d-2": {
        status: "reported",
        missing: { cause: "stalled", note: "tab state: idle", at: "2026-11-01T02:11:00.000Z" },
        report: { outcome: "done", summary: "3 packages behind", evidence: [], at: "2026-11-01T02:30:00.000Z" },
      },
    })
    expect(withDeliveryReport(run(1, { deliveryId: "d-1" }), store)).toMatchObject({
      deliveryStatus: "missing",
      deliveryMissing: { cause: "turn-failed", reason: "turn-failed: Not logged in · Please run /login" },
    })
    const reported = withDeliveryReport(run(2, { deliveryId: "d-2" }), store)
    expect(reported.deliveryStatus).toBe("reported")
    expect(reported.deliveryMissing).toBeUndefined()
  })
})
