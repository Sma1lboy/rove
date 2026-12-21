import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { AutomationsStore } from "@sma1lboy/rove-daemon/daemon/automations/automations-store.ts"
import {
  type DaemonHandlerContext,
  createDaemonHandlerRegistry,
  dispatchDaemonRequest,
} from "@sma1lboy/rove-daemon/daemon/handlers/handlers.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { AttentionInboxStore } from "@sma1lboy/rove-daemon/daemon/stores/attention-inbox.ts"
import { DeliveriesStore } from "@sma1lboy/rove-daemon/daemon/stores/deliveries-store.ts"
import type { DeliveryDeps } from "@sma1lboy/rove-daemon/daemon/stores/delivery-ops.ts"
import { NOW } from "./automation-runner-fixtures.ts"

export const TASK = "task-1"
export const TAB = "tab-1"

export async function deliveryHarness() {
  const dir = mkdtempSync(join(tmpdir(), "rove-deliveries-"))
  let clock = NOW
  const bus = new DaemonEventBus()
  const inbox = new AttentionInboxStore(join(dir, "attention-inbox.json"), bus, () => clock)
  await inbox.init()
  const deliveries = new DeliveriesStore(join(dir, "deliveries.json"), () => clock)
  await deliveries.init()
  const automations = new AutomationsStore(join(dir, "automations.json"), () => clock)
  await automations.init()
  const cardReports: Array<{ id: string; summary?: string }> = []
  const orch = {
    getTask: (id: string) => (id === TASK ? { id } : undefined),
    setWorkerReport: async (id: string, report: { summary?: string }) => {
      cardReports.push({ id, ...report })
    },
  }
  const deps = { deliveries, inbox, orch, automations, now: () => clock } as unknown as DeliveryDeps
  const ctx = { deliveries, inbox, orch, automations } as unknown as DaemonHandlerContext
  const registry = createDaemonHandlerRegistry()
  const rpc = (name: string, payload: Record<string, unknown>) => dispatchDaemonRequest(registry, name, payload, ctx)
  const rows = () => inbox.snapshot().filter((item) => item.state === "report_missing")
  return {
    dir,
    bus,
    deliveries,
    inbox,
    automations,
    deps,
    rpc,
    rows,
    cardReports,
    advance: (ms: number) => {
      clock += ms
    },
    arm: () => deliveries.arm({ taskId: TASK, tabId: TAB, source: "send", promptHead: "do the thing" }),
  }
}
