import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { AttentionInboxStore } from "@sma1lboy/rove-daemon/daemon/attention-inbox"
import { DeliveriesStore } from "@sma1lboy/rove-daemon/daemon/deliveries-store"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/event-bus"
import {
  type DaemonHandlerContext,
  createDaemonHandlerRegistry,
  dispatchDaemonRequest,
} from "@sma1lboy/rove-daemon/daemon/handlers"
import { describe, expect, it } from "vitest"

const WORKER = { id: "w1", title: "fix login", branch: "auth/login-fix", dispatcher: { taskId: "m1", tabId: "tab-2" } }
const SEAT = { id: "m1", kind: "dir", worktreePath: "/repo", vendor: "claude" }

async function harness(seatTabKind?: string, from?: { taskId: string; tabId: string }) {
  const dir = mkdtempSync(join(tmpdir(), "rove-report-notice-"))
  const inbox = new AttentionInboxStore(join(dir, "inbox.json"), new DaemonEventBus())
  await inbox.init()
  const deliveries = new DeliveriesStore(join(dir, "deliveries.json"))
  await deliveries.init()
  const pasted: Array<{ id: string; tabId: string; text: string }> = []
  const tasks: Record<string, unknown> = { w1: WORKER, m1: SEAT, s3: { ...SEAT, id: "s3" } }
  const ctx = {
    deliveries,
    inbox,
    orch: { getTask: (id: string) => tasks[id], listTasks: () => [WORKER, SEAT], setWorkerReport: async () => {} },
    activity: { stateOf: () => "running" },
    rowStatus: { list: () => ({ tasks: { m1: { tabs: seatTabKind ? { "tab-2": { kind: seatTabKind } } : {} } } }) },
    runtime: {
      deliverPromptToLiveEngineTabDetailed: async (t: { id: string; tabId: string }, text: string) => {
        pasted.push({ id: t.id, tabId: t.tabId, text })
        return { outcome: "delivered", tabId: t.tabId }
      },
    },
  } as unknown as DaemonHandlerContext
  const registry = createDaemonHandlerRegistry()
  const delivery = await deliveries.arm({ taskId: "w1", tabId: "tab-1", source: "send", promptHead: "fix it", from })
  const report = () =>
    dispatchDaemonRequest(
      registry,
      "delivery.report",
      { deliveryId: delivery.id, outcome: "done", summary: "login fixed\nlong detail", evidence: ["abc123"] },
      ctx,
    )
  return { pasted, report }
}

describe("delivery.report on a dispatched worker", () => {
  it("pastes one line with the outcome into the dispatcher's tab, asking nothing back", async () => {
    const h = await harness()
    await h.report()
    expect(h.pasted).toEqual([
      {
        id: "m1",
        tabId: "tab-2",
        text: '[ROVE REPORT] "fix login" (task w1, branch auth/login-fix) done: login fixed',
      },
    ])
  })

  it("a report on a send from a third session goes to that session, not to the worker's creator", async () => {
    const h = await harness(undefined, { taskId: "s3", tabId: "tab-1" })
    await h.report()
    expect(h.pasted.map((p) => [p.id, p.tabId])).toEqual([["s3", "tab-1"]])
  })

  it("pastes nothing while the dispatcher's tab is at a menu", async () => {
    const h = await harness("needs-input")
    await h.report()
    expect(h.pasted).toEqual([])
  })
})
