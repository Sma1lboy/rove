import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { TaskActivityState } from "@sma1lboy/rove-daemon/daemon/contracts/attention-contracts.ts"
import {
  type DaemonHandlerContext,
  createDaemonHandlerRegistry,
  dispatchDaemonRequest,
} from "@sma1lboy/rove-daemon/daemon/handlers/handlers.ts"
import { pasteQueued } from "@sma1lboy/rove-daemon/daemon/handlers/session/handlers-queue.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { AttentionInboxStore } from "@sma1lboy/rove-daemon/daemon/stores/attention-inbox.ts"
import { DeliveriesStore } from "@sma1lboy/rove-daemon/daemon/stores/deliveries-store.ts"
import { PromptQueue } from "@sma1lboy/rove-daemon/daemon/stores/prompt-queue.ts"
import { describe, expect, it, vi } from "vitest"

const WORKER = { id: "w1", title: "fix login", branch: "auth/login-fix", dispatcher: { taskId: "m1", tabId: "tab-2" } }
const SEAT = { id: "m1", kind: "dir", worktreePath: "/repo", vendor: "claude" }

async function harness(
  seat: { state?: TaskActivityState; menu?: boolean; paste?: Promise<void> } = {},
  from?: { taskId: string; tabId: string },
) {
  const dir = mkdtempSync(join(tmpdir(), "rove-report-notice-"))
  const inbox = new AttentionInboxStore(join(dir, "inbox.json"), new DaemonEventBus())
  await inbox.init()
  const deliveries = new DeliveriesStore(join(dir, "deliveries.json"))
  await deliveries.init()
  const pasted: Array<{ id: string; tabId: string; text: string }> = []
  const tasks: Record<string, unknown> = { w1: WORKER, m1: SEAT, s3: { ...SEAT, id: "s3" } }
  const bus = new DaemonEventBus()
  const now = { state: seat.state ?? "idle", menu: seat.menu === true, answeredAt: undefined as number | undefined }
  const tracked: Promise<void>[] = []
  const ctx = {
    track: (work: Promise<void>) => void tracked.push(work),
    deliveries,
    inbox,
    orch: { getTask: (id: string) => tasks[id], listTasks: () => [WORKER, SEAT], setWorkerReport: async () => {} },
    activity: { stateOf: () => now.state },
    rowStatus: {
      list: () => ({ tasks: { m1: { tabs: now.menu ? { "tab-2": { kind: "needs-input" } } : {} } } }),
      answeredAt: () => now.answeredAt,
    },
    runtime: {
      deliverPromptToLiveEngineTabDetailed: async (t: { id: string; tabId: string }, text: string) => {
        await seat.paste
        pasted.push({ id: t.id, tabId: t.tabId, text })
        return { outcome: "delivered", tabId: t.tabId }
      },
    },
  } as unknown as DaemonHandlerContext
  const promptQueue = new PromptQueue(
    bus,
    () => now.state,
    (item) => pasteQueued(ctx, item),
    Date.now,
    () => Promise.resolve(),
    () => now.answeredAt,
  )
  Object.assign(ctx, { promptQueue })
  const seatGoes = (state: TaskActivityState, over: { menu?: boolean; answered?: boolean } = {}) => {
    now.state = state
    now.menu = over.menu === true
    if (over.answered) now.answeredAt = Date.now()
    bus.publish("engine-state", { taskId: "m1", tabId: "tab-2", state, at: Date.now() })
  }
  const registry = createDaemonHandlerRegistry()
  const delivery = await deliveries.arm({ taskId: "w1", tabId: "tab-1", source: "send", promptHead: "fix it", from })
  const send = () =>
    dispatchDaemonRequest(
      registry,
      "delivery.report",
      { deliveryId: delivery.id, outcome: "done", summary: "login fixed\nlong detail", evidence: ["abc123"] },
      ctx,
    )
  const report = async () => {
    const reply = await send()
    if (!seat.paste) await Promise.all(tracked)
    return reply
  }
  return { pasted, report, seatGoes, promptQueue, tracked }
}

describe("delivery.report on a dispatched worker", () => {
  it("answers the worker once the report is saved, while the paste is still going, and shutdown can wait for it", async () => {
    let landed = () => {}
    const paste = new Promise<void>((resolve) => {
      landed = resolve
    })
    const h = await harness({ paste })
    expect(await h.report()).toMatchObject({ delivery: { report: { outcome: "done" } } })
    expect(h.pasted).toEqual([])
    expect(h.tracked).toHaveLength(1)
    landed()
    await Promise.all(h.tracked)
    expect(h.pasted).toHaveLength(1)
  })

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

  it("a menu on the dispatcher's tab holds the report until the menu is answered and that turn ends", async () => {
    const h = await harness({ state: "permission_needed", menu: true })
    await h.report()
    h.seatGoes("turn_complete", { answered: true })
    await vi.waitFor(() => expect(h.pasted.map((p) => p.text)).toEqual([expect.stringContaining("done: login fixed")]))
    expect(h.promptQueue.list()).toEqual([])
  })

  it("a stray Stop over a menu nobody answered pastes nothing", async () => {
    const h = await harness({ state: "permission_needed", menu: true })
    await h.report()
    h.seatGoes("turn_complete")
    expect(h.promptQueue.list()).toHaveLength(1)
    h.seatGoes("running")
    h.seatGoes("turn_complete")
    await vi.waitFor(() => expect(h.pasted).toHaveLength(1))
  })

  it("reports that come in mid-turn wait for its end and land as one prompt", async () => {
    const h = await harness({ state: "running" })
    await h.report()
    await h.report()
    expect(h.pasted).toEqual([])
    h.seatGoes("running")
    h.seatGoes("turn_complete")
    await vi.waitFor(() => expect(h.pasted).toHaveLength(1))
    expect(h.pasted[0]?.text.match(/\[ROVE REPORT\]/g)).toHaveLength(2)
  })
})
