import { mkdtempSync } from "node:fs"
import { rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DaemonTask } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import {
  type DaemonHandlerContext,
  createDaemonHandlerRegistry,
  dispatchDaemonRequest,
} from "@sma1lboy/rove-daemon/daemon/handlers/handlers.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { AttentionInboxStore } from "@sma1lboy/rove-daemon/daemon/stores/attention-inbox.ts"
import { DeliveriesStore } from "@sma1lboy/rove-daemon/daemon/stores/deliveries-store.ts"
import { GatesStore } from "@sma1lboy/rove-daemon/daemon/stores/gates-store.ts"
import { afterEach, describe, expect, it, vi } from "vitest"

const LIMITED_AT = Date.parse("2026-12-31T01:00:00.000Z")
const RESET = new Date(LIMITED_AT + 7_200_000).toISOString()

describe.each(["claude", "codex"])("a %s session whose engine is gone when its limit resets", (vendor) => {
  const dirs: string[] = []
  afterEach(async () => {
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
  })

  type Reopen = NonNullable<DaemonHandlerContext["runtime"]["reopenTab"]>

  async function setup(reopen: () => ReturnType<Reopen>, overrides: Partial<DaemonTask> = {}) {
    const dir = mkdtempSync(join(tmpdir(), "rove-quota-lost-"))
    dirs.push(dir)
    const world = {
      alive: false,
      typed: 0,
      paste: async (): Promise<void> => {},
      lookUp: async (): Promise<void> => {},
      task: {
        id: "t1",
        title: "t1",
        repo: "/repo",
        branch: "b",
        worktreePath: "/wt/t1",
        kind: "task",
        status: "in_progress",
        vendor,
        createdAt: RESET,
        updatedAt: RESET,
        quotaResume: { resumeAt: RESET, requestedAt: new Date(LIMITED_AT).toISOString(), tabId: "tab-2" },
        ...overrides,
      } as DaemonTask,
    }
    const paste = async () => {
      if (!world.alive) return false
      world.typed++
      await world.paste()
      return true
    }
    const reopenTab = vi.fn<Reopen>(async () => {
      const said = await reopen()
      if (said === "reopened") world.alive = true
      return said
    })
    const boot = async () => {
      const inbox = new AttentionInboxStore(join(dir, "inbox.json"), new DaemonEventBus())
      await inbox.init()
      const deliveries = new DeliveriesStore(join(dir, "deliveries.json"))
      await deliveries.init()
      const gates = new GatesStore(join(dir, "gates.json"))
      await gates.init()
      const ctx = {
        orch: {
          listTasks: () => [world.task],
          getTask: () => world.task,
          setQuotaResume: async (_id: string, state: DaemonTask["quotaResume"] | null) => {
            world.task = { ...world.task, quotaResume: state ?? undefined }
          },
        },
        activity: { entryOf: () => ({ state: "dead", detail: {} }) },
        gates,
        deliveries,
        inbox,
        daemon: { socketPath: "/nowhere" },
        quotaUsage: { peek: () => null },
        runtime: {
          defaultTaskVendor: vendor,
          reopenTab,
          deliverPromptToLiveEngine: paste,
          deliverPromptToLiveEngineDetailed: async () =>
            (await paste()) ? { outcome: "delivered", tabId: "tab-2" } : { outcome: "no-session" },
          deliverPromptToLiveEngineTabDetailed: async ({
            tabId,
            hold,
          }: { tabId: string; hold: () => string | null }) => {
            await world.lookUp()
            if (world.alive && hold()) return { outcome: hold() }
            return (await paste()) ? { outcome: "delivered", tabId } : { outcome: "no-session" }
          },
        },
      } as unknown as DaemonHandlerContext
      const resume = async () => {
        const reply = await dispatchDaemonRequest(createDaemonHandlerRegistry(), "task.resumeQuota", {}, ctx)
        return (reply as { results: { status: string }[] }).results.map((row) => row.status)
      }
      return { inbox, resume }
    }
    const first = await boot()
    await first.inbox.record("t1", "turn-failed", { failure: "rate_limit" }, "tab-2", LIMITED_AT)
    const waitsInInbox = (inbox: AttentionInboxStore) =>
      inbox.snapshot().map((item) => [item.state, item.tabId, item.detail?.interrupted?.reason, item.unread])
    return { world, first, boot, reopenTab, waitsInInbox }
  }

  const waiting = [["rate_limited", "tab-2", "limit", true]]

  it("opens its conversation again and sends one message", async () => {
    const { world, first, reopenTab } = await setup(async () => "reopened")
    expect(await first.resume()).toEqual(["resumed"])
    expect(await first.resume()).toEqual([])
    expect(world.typed).toBe(1)
    expect(reopenTab.mock.calls).toEqual([["/nowhere", "t1", "tab-2", LIMITED_AT]])
  })

  it("asks to be continued in the Inbox when it cannot be opened", async () => {
    const { world, first, waitsInInbox } = await setup(async () => "failed")
    expect(await first.resume()).toEqual(["not-delivered"])
    expect(waitsInInbox(first.inbox)).toEqual(waiting)
    expect(world.typed).toBe(0)
    expect(await first.resume()).toEqual([])
  })

  it("asks in the Inbox when an older Rove set up the wait without its tab and the row is gone", async () => {
    const { world, first, reopenTab, waitsInInbox } = await setup(async () => "reopened", {
      quotaResume: { resumeAt: RESET, requestedAt: new Date(LIMITED_AT).toISOString() },
    })
    await first.inbox.deleteTask("t1")
    expect(await first.resume()).toEqual(["not-delivered"])
    expect(waitsInInbox(first.inbox)).toEqual([["rate_limited", "tab-1", "limit", true]])
    expect(reopenTab).not.toHaveBeenCalled()
    expect(world.typed).toBe(0)
  })

  it.each([
    ["the user ended it", async () => "closed" as const, {}],
    ["it is marked done", async () => "reopened" as const, { status: "done" as const }],
  ])("stays closed when %s", async (_why, reopen, overrides) => {
    const { world, first, waitsInInbox } = await setup(reopen, overrides)
    await first.resume()
    expect(world.typed).toBe(0)
    expect(world.task.quotaResume).toBeUndefined()
    expect(waitsInInbox(first.inbox)).toEqual([["rate_limited", "tab-2", undefined, true]])
  })

  it("sends nothing when the user went on while it was being opened", async () => {
    const h = await setup(async () => {
      h.world.task = { ...h.world.task, quotaResume: undefined }
      return "reopened"
    })
    await h.first.resume()
    expect(h.reopenTab).toHaveBeenCalledOnce()
    expect(h.world.typed).toBe(0)
  })

  it("sends nothing when the engine goes on by itself just before Rove types", async () => {
    const { world, first, waitsInInbox } = await setup(async () => "reopened")
    world.alive = true
    world.lookUp = async () => {
      world.task = { ...world.task, quotaResume: undefined }
      await first.inbox.record("t1", "turn-start", undefined, "tab-2")
    }
    expect(await first.resume()).toEqual(["declined"])
    expect(world.typed).toBe(0)
    expect(waitsInInbox(first.inbox)).toEqual([])
  })

  it("does not send again after a restart in the middle of sending, and says so in the Inbox", async () => {
    const { world, first, boot, waitsInInbox } = await setup(async () => "reopened")
    world.alive = true
    world.paste = () => new Promise(() => {})
    void first.resume()
    await vi.waitFor(() => expect(world.typed).toBe(1))
    const second = await boot()
    await second.resume()
    expect(world.typed).toBe(1)
    expect(waitsInInbox(second.inbox)).toEqual(waiting)
    expect(world.task.quotaResume).toBeUndefined()
  })
})
