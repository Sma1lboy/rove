import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import type { RowStatusKind, TaskStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { startSandboxIdleWatch } from "../../src/machines/sandbox-idle.ts"

const MINUTE = 60_000
const row = (kind: RowStatusKind): TaskStatus => ({ task: { kind, since: 0 }, tabs: {} })

let stopWatch = (): void => {}

function start(renew: () => Promise<void> = async () => {}) {
  const bus = new DaemonEventBus()
  const did = { renew: 0, stop: 0 }
  stopWatch = startSandboxIdleWatch(bus, {
    sandboxes: () => ["box"],
    renew: () => {
      did.renew++
      return renew()
    },
    stop: async () => {
      did.stop++
    },
  })
  bus.publish("task.snapshot", {
    tasks: [{ id: "here", workspace: { backend: "remote", machine: "box", path: "/w" } }, { id: "elsewhere" }] as never,
  })
  const far = (kind: RowStatusKind, state: "online" | "offline" = "online") =>
    bus.publish("machines", {
      machines: [{ alias: "box", hostLabel: "box", state }],
      tasks: [{ id: "there", origin: { machineId: "box", hostLabel: "box" } }] as never,
      live: { activity: {}, changes: {}, tokens: {}, status: { there: row(kind) } },
    })
  let rev = 0
  const local = (id: string, kind: RowStatusKind) =>
    bus.publish("row.status", { tasks: { [id]: row(kind) }, rev: ++rev })
  return { did, local, far }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  stopWatch()
  vi.useRealTimers()
})

test.each(["here, with no Rove window open", "in the sandbox"])(
  "a sandbox is renewed and never stopped while a session works in it (agent: %s)",
  async (agent) => {
    const watch = start()
    if (agent === "in the sandbox") watch.far("running")
    else watch.local("here", "running")
    await vi.advanceTimersByTimeAsync(180 * MINUTE)
    expect(watch.did.stop).toBe(0)
    expect(watch.did.renew).toBeGreaterThanOrEqual(30)
  },
)

test("a sandbox that is only connected is not renewed, and is stopped an hour after its last work", async () => {
  const { did, local, far } = start()
  local("here", "running")
  local("here", "needs-input")
  far("unseen")
  did.renew = 0
  await vi.advanceTimersByTimeAsync(58 * MINUTE)
  local("elsewhere", "running")
  expect(did).toEqual({ renew: 0, stop: 0 })
  await vi.advanceTimersByTimeAsync(3 * MINUTE)
  expect(did).toEqual({ renew: 0, stop: 1 })
})

test("time asleep or disconnected does not count as unused: what the sandbox did then is not known", async () => {
  const { did, far } = start()
  far("idle")
  await vi.advanceTimersByTimeAsync(30 * MINUTE)
  vi.setSystemTime(Date.now() + 8 * 60 * MINUTE)
  await vi.advanceTimersByTimeAsync(55 * MINUTE)
  expect(did.stop).toBe(0)
  far("running", "offline")
  await vi.advanceTimersByTimeAsync(120 * MINUTE)
  far("idle")
  await vi.advanceTimersByTimeAsync(55 * MINUTE)
  expect(did.stop).toBe(0)
  await vi.advanceTimersByTimeAsync(10 * MINUTE)
  expect(did.stop).toBeGreaterThan(0)
})

test("a failed renewal is tried again within a minute, not on every status change", async () => {
  const { did, local } = start(async () => {
    throw new Error("offline")
  })
  local("here", "running")
  await vi.advanceTimersByTimeAsync(1000)
  local("here", "running")
  expect(did.renew).toBe(1)
  await vi.advanceTimersByTimeAsync(MINUTE)
  expect(did.renew).toBe(2)
})
