import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { AttentionInboxItem, DaemonTask, Gate } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { DaemonRequestName } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import {
  type DaemonHandlerContext,
  createDaemonHandlerRegistry,
  dispatchDaemonRequest,
} from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { AttentionInboxStore } from "@sma1lboy/rove-daemon/daemon/stores/attention-inbox.ts"
import { DeliveriesStore } from "@sma1lboy/rove-daemon/daemon/stores/deliveries-store.ts"
import { GatesStore } from "@sma1lboy/rove-daemon/daemon/stores/gates-store.ts"
import { NOW } from "./automation-runner-fixtures.ts"
import { fakeCtx } from "./handler-test-context.ts"

type Delivery = { tabId?: string; text: string }

export interface GateRpc {
  gate: Gate
  gates: Gate[]
  items: AttentionInboxItem[]
  delivered: boolean
  text: string | null
  gateIds: string[]
}
export type Call = (name: DaemonRequestName, payload?: Record<string, unknown>) => Promise<GateRpc>

export const TASK = {
  id: "t1",
  title: "Worker",
  repo: "/repo",
  worktreePath: "/repo",
  kind: "task",
  status: "in_progress",
  branch: "feat/x",
  createdAt: new Date(NOW).toISOString(),
  updatedAt: new Date(NOW).toISOString(),
} satisfies DaemonTask

export function gatesHarness(dirs: string[]) {
  return async function setup(opts: { engine?: "live" | "none"; requireReport?: boolean } = {}) {
    const dir = mkdtempSync(join(tmpdir(), "rove-gates-"))
    dirs.push(dir)
    const bus = new DaemonEventBus()
    const published: Array<{ channel: string; payload: unknown }> = []
    bus.onPublish((e) => published.push({ channel: e.channel, payload: e.payload }))
    const inbox = new AttentionInboxStore(join(dir, "attention-inbox.json"), bus, () => 100)
    await inbox.init()
    const gates = new GatesStore(join(dir, "gates.json"), () => new Date("2026-10-12T00:00:00.000Z"))
    inbox.setProjection(() => gates.inboxItems())
    gates.setOnChange(() => {
      bus.publish("gates", { gates: gates.active() })
      inbox.publish()
    })
    await gates.init()
    const deliveries = new DeliveriesStore(join(dir, "deliveries.json"))
    await deliveries.init()

    const delivered: Delivery[] = []
    const engine = opts.engine ?? "live"
    const deliver = async (target: { tabId?: string; hold?: () => string | null }, text: string) => {
      if (engine === "none") return { outcome: "no-session" as const }
      const held = target.hold?.()
      if (held) return { outcome: held, needs: "Approve changes" }
      delivered.push({ ...(target.tabId ? { tabId: target.tabId } : {}), text })
      return { outcome: "delivered" as const, tabId: target.tabId ?? "tab-1" }
    }
    const task = opts.requireReport ? { ...TASK, requireReport: true } : TASK
    const base = fakeCtx({
      getTask: (id: string) => (id === TASK.id ? task : undefined),
      setWorkerReport: async () => {},
    })
    const ctx: DaemonHandlerContext = {
      ...base.ctx,
      bus,
      activity: Object.assign(base.ctx.activity, { stateOf: () => undefined }),
      inbox,
      gates,
      deliveries,
      runtime: {
        ...base.ctx.runtime,
        reopenTab: async () => "failed",
        deliverPromptToLiveEngineTabDetailed: deliver,
        deliverPromptToLiveEngineDetailed: (_task: unknown, text: string) => deliver({}, text),
      } as unknown as DaemonHandlerContext["runtime"],
    }
    const call: Call = (name, payload = {}) =>
      dispatchDaemonRequest(createDaemonHandlerRegistry(), name, payload, ctx) as Promise<GateRpc>
    const rows = async () => (await call("attention.list")).items
    return { dir, bus, published, inbox, gates, deliveries, ctx, call, rows, delivered }
  }
}
