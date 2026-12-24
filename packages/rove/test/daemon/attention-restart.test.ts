import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { programStatusActivity } from "@sma1lboy/rove-daemon/daemon/activity/program-status-activity.ts"
import type { ProgramStatusEvent } from "@sma1lboy/rove-daemon/daemon/activity/program-status-event.ts"
import { claimRestorer } from "@sma1lboy/rove-daemon/daemon/activity/restore-claim.ts"
import type { EngineActivityKind } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { ENGINE_REPORT_HANDLER } from "@sma1lboy/rove-daemon/daemon/handlers/session/handlers-engine-report.ts"
import { type ChannelEvent, DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { AttentionInboxStore } from "@sma1lboy/rove-daemon/daemon/stores/attention-inbox.ts"
import { RowStatusStore } from "@sma1lboy/rove-daemon/daemon/stores/row-status-store.ts"
import type { TaskStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { ModEventReducer } from "@sma1lboy/rove-daemon/mods/events.ts"
import { afterEach, describe, expect, it } from "vitest"

const T = "task"
const open: { close(): void }[] = []
let clock = 1000

async function boot(path: string) {
  const now = () => clock
  const bus = new DaemonEventBus()
  const activity = new DaemonActivityRegistry(bus, 60_000, now)
  const inbox = new AttentionInboxStore(path, bus, now)
  await inbox.init()
  const rows = new RowStatusStore({
    bus,
    listSessions: async () => [],
    readEpisode: async () => undefined,
    anyGui: () => false,
    tablessOf: (taskId) => activity.tablessOf(taskId),
    now,
  })
  bus.publish("task.snapshot", { tasks: [{ id: T, repo: "/r" }] } as never)
  open.push(activity, rows)
  const report = async (tab: string, kind: EngineActivityKind, detail?: object) => {
    clock += 10
    activity.report(T, kind, detail, tab, undefined, undefined, undefined, clock)
    await inbox.record(T, kind, detail, tab, clock)
  }
  const handle = async (tab: string) => {
    clock += 10
    await inbox.deleteEpisode(T, tab)
  }
  const kinds = async () => {
    await new Promise((resolve) => setTimeout(resolve, 60))
    const { task, tabs } = rows.list().tasks[T] as TaskStatus
    return [task.kind, ...Object.keys(tabs).map((id) => `${id}:${tabs[id]?.kind}`)]
  }
  const screen = (tabId: string, blocked: boolean) =>
    ENGINE_REPORT_HANDLER.handle({ source: "screen", taskId: T, tabId, blocked }, {
      activity,
      inbox,
      orch: { listTasks: () => [{ id: T }] },
    } as never)
  return {
    bus,
    screen,
    activity,
    inbox,
    report,
    handle,
    kinds,
    status: programStatusActivity(activity, () => true, inbox, undefined, undefined, { now }),
    engineSeen: claimRestorer(inbox, activity),
  }
}

const inboxPath = async () => join(await mkdtemp(join(tmpdir(), "rove-restart-")), "inbox.json")

const status = (tab: string, state: "blocked" | "working" | null, at: number): ProgramStatusEvent => ({
  key: `${T}::${tab}`,
  generation: "one",
  revision: state === null ? 2 : 1,
  at,
  status: state && { id: "", state, at, ...(state === "blocked" ? { kind: "permission" as const } : {}) },
})

afterEach(() => {
  for (const it of open.splice(0)) it.close()
})

describe("the row follows its tabs", () => {
  it("handling one tab's question leaves the row on what the other tabs say", async () => {
    const daemon = await boot(await inboxPath())
    await daemon.report("tab-1", "awaiting-input")
    await daemon.report("tab-2", "turn-complete")
    expect(await daemon.kinds()).toEqual(["needs-input", "tab-1:needs-input", "tab-2:unseen"])
    await daemon.handle("tab-1")
    expect(await daemon.kinds()).toEqual(["unseen", "tab-1:idle", "tab-2:unseen"])
    await daemon.handle("tab-2")
    expect((await daemon.kinds())[0]).toBe("idle")
  })

  it("a report that names no tab still reaches the row", async () => {
    const daemon = await boot(await inboxPath())
    daemon.activity.report(T, "awaiting-input")
    expect(await daemon.kinds()).toEqual(["needs-input"])
  })
})

describe("after a daemon restart", () => {
  it("each tab shows what the Inbox still holds, and nothing already handled or without an engine", async () => {
    const path = await inboxPath()
    const before = await boot(path)
    await before.report("tab-1", "awaiting-input")
    await before.report("tab-2", "turn-failed", { failure: "rate_limit" })
    await before.report("tab-3", "turn-failed", { failure: "other" })
    await before.report("tab-4", "awaiting-input")
    await before.handle("tab-3")
    const held = before.inbox.snapshot()

    const after = await boot(path)
    for (const tab of ["tab-1", "tab-2", "tab-3"]) {
      after.activity.observeTab(T, tab, "rest")
      after.engineSeen(T, tab)
      after.engineSeen(T, tab)
    }
    expect(await after.kinds()).toEqual([
      "needs-input",
      "tab-1:needs-input",
      "tab-2:attention",
      "tab-3:idle",
      "tab-4:idle",
    ])
    expect(after.activity.stateOf(T, "tab-2")).toBe("rate_limited")
    expect(after.inbox.snapshot()).toEqual(held)
  })

  it("a terminal status replayed by the PTY host stays quiet once handled, and one the old daemon missed does not", async () => {
    const path = await inboxPath()
    const before = await boot(path)
    clock += 10
    const asked = clock
    await before.status(status("tab-1", "blocked", asked))
    await before.status(status("tab-2", "blocked", asked))
    await before.handle("tab-1")

    const after = await boot(path)
    await after.status(status("tab-1", "blocked", asked))
    await after.status(status("tab-2", "blocked", asked))
    await after.status(status("tab-3", "blocked", asked + 5))
    expect((await after.kinds()).sort()).toEqual(["needs-input", "tab-2:needs-input", "tab-3:needs-input"])
    expect(after.inbox.snapshot().map((item) => item.tabId)).toEqual(["tab-2", "tab-3"])
  })

  it("a handled engine death does not turn the row red again", async () => {
    const path = await inboxPath()
    const before = await boot(path)
    const exit = { code: 1, signal: null }
    clock += 10
    const died = clock
    before.activity.recordEngineDeath(T, "tab-1", exit, died)
    await before.inbox.recordEngineDeath(T, "tab-1", { exit }, died)
    await before.handle("tab-1")

    const after = await boot(path)
    expect(after.inbox.settledBeforeBoot(T, "tab-1", died)).toBe(true)
    expect(after.inbox.settledBeforeBoot(T, "tab-2", died + 5)).toBe(false)
  })

  it("one tab's newer status does not hide a question the old daemon missed in another", async () => {
    const path = await inboxPath()
    const before = await boot(path)
    clock += 10
    const missed = clock
    await before.status(status("tab-2", "blocked", missed + 1))
    const after = await boot(path)
    await after.status(status("tab-1", "blocked", missed))
    expect(await after.kinds()).toContain("tab-1:needs-input")
    expect(after.inbox.snapshot().map((item) => item.tabId)).toContain("tab-1")
  })

  it("a question read off the screen clears from the screen", async () => {
    const path = await inboxPath()
    const before = await boot(path)
    await before.report("tab-1", "awaiting-input", { screen: true })
    const after = await boot(path)
    after.engineSeen(T, "tab-1")
    expect(await after.kinds()).toEqual(["needs-input", "tab-1:needs-input"])
    expect(after.activity.reportScreen(T, "tab-1", false)).toBe(true)
    expect((await after.kinds())[0]).toBe("idle")
  })

  it("a restored question from an engine that only has hooks still ends with its turn", async () => {
    const path = await inboxPath()
    const before = await boot(path)
    await before.report("tab-1", "awaiting-input")
    const after = await boot(path)
    after.engineSeen(T, "tab-1")
    await after.report("tab-1", "turn-complete")
    expect(after.activity.stateOf(T, "tab-1")).toBe("turn_complete")
  })

  it("a usage limit read from the engine's log stays a usage limit when its bare error is replayed", async () => {
    const path = await inboxPath()
    const before = await boot(path)
    clock += 10
    const at = clock
    const limit = { failure: "rate_limit", note: "You've hit your usage limit" } as const
    await before.inbox.record(T, "turn-failed", limit, "tab-1", at)
    await before.inbox.claimStatus(T, "tab-1", at)
    const after = await boot(path)
    after.engineSeen(T, "tab-1")
    await after.status({ ...status("tab-1", "working", at), status: { id: "", state: "error", at } })
    expect(after.activity.entryOf(T, "tab-1")).toMatchObject({ state: "rate_limited", detail: limit })
  })

  it("the program can still take its question back when the restore came before its replay", async () => {
    const path = await inboxPath()
    const before = await boot(path)
    clock += 10
    const asked = clock
    await before.status(status("tab-1", "blocked", asked))
    const after = await boot(path)
    after.engineSeen(T, "tab-1")
    await after.status(status("tab-1", "blocked", asked))
    expect((await after.kinds())[0]).toBe("needs-input")
    clock += 10
    await after.status(status("tab-1", null, clock))
    expect((await after.kinds())[0]).toBe("idle")
    expect(after.inbox.snapshot()).toEqual([])
  })

  it("a question the program withdrew while the daemon was down does not light the row, and the Inbox keeps it", async () => {
    for (const restoreFirst of [true, false]) {
      const path = await inboxPath()
      const before = await boot(path)
      clock += 10
      await before.status(status("tab-1", "blocked", clock))
      const after = await boot(path)
      clock += 10
      if (restoreFirst) after.engineSeen(T, "tab-1")
      await after.status(status("tab-1", null, clock))
      after.engineSeen(T, "tab-1")
      expect((await after.kinds())[0]).toBe("idle")
      expect(after.inbox.snapshot().map((item) => item.state)).toEqual(["permission_needed"])
    }
  })

  it("a prompt still on the screen after a restart is not filed again, handled or not", async () => {
    const path = await inboxPath()
    const before = await boot(path)
    await before.screen("tab-1", true)
    await before.screen("tab-2", true)
    await before.handle("tab-1")
    const held = before.inbox.snapshot()
    const after = await boot(path)
    clock += 10
    await after.screen("tab-1", true)
    await after.screen("tab-2", true)
    expect(after.inbox.snapshot()).toEqual(held)
    expect(await after.kinds()).toEqual(["needs-input", "tab-2:needs-input"])
    await after.screen("tab-1", false)
    await after.screen("tab-1", true)
    expect(after.inbox.snapshot().map((item) => item.tabId)).toEqual(["tab-2", "tab-1"])
  })

  it("a question reported without a tab comes back on the row", async () => {
    const path = await inboxPath()
    const before = await boot(path)
    clock += 10
    await before.inbox.record(T, "awaiting-input", undefined, null, clock)
    const after = await boot(path)
    after.engineSeen(T, "tab-1")
    expect((await after.kinds())[0]).toBe("needs-input")
  })

  it("mods hear a question once, not again after a restart", async () => {
    const path = await inboxPath()
    const before = await boot(path)
    await before.report("tab-1", "awaiting-input")
    const after = await boot(path)
    const mods = new ModEventReducer()
    const heard: string[] = []
    const take = (event: ChannelEvent) => heard.push(...mods.reduce(event).map((it) => it.event))
    after.bus.snapshot().forEach(take)
    after.bus.onPublish(take)
    after.engineSeen(T, "tab-1")
    expect(heard).not.toContain("agent.permission-needed")
    await after.report("tab-2", "awaiting-input")
    expect(heard).toContain("agent.permission-needed")
  })

  it("a turn that moved on while the daemon was down is not pulled back to its old question", async () => {
    const path = await inboxPath()
    const before = await boot(path)
    await before.report("tab-1", "awaiting-input")
    const after = await boot(path)
    clock += 10
    await after.status(status("tab-1", "working", clock))
    after.engineSeen(T, "tab-1")
    expect(await after.kinds()).toEqual(["running", "tab-1:running"])
    expect(after.inbox.snapshot()).toEqual([])
  })

  it("a new engine in the tab does not inherit the last one's question, and the Inbox keeps it", async () => {
    const path = await inboxPath()
    const before = await boot(path)
    await before.report("tab-1", "awaiting-input")
    await before.report("tab-1", "session-start")
    await before.report("tab-2", "turn-failed", { failure: "other" })
    await before.report("tab-2", "turn-interrupted")
    const after = await boot(path)
    after.engineSeen(T, "tab-1")
    after.engineSeen(T, "tab-2")
    expect((await after.kinds())[0]).toBe("idle")
    expect(after.inbox.snapshot().map((item) => [item.tabId, item.state])).toEqual([
      ["tab-1", "permission_needed"],
      ["tab-2", "error"],
    ])
  })

  it("interrupting the engine at its question answers it", async () => {
    const daemon = await boot(await inboxPath())
    await daemon.report("tab-1", "awaiting-input")
    await daemon.report("tab-1", "turn-interrupted")
    expect(await daemon.kinds()).toEqual(["idle", "tab-1:idle"])
    expect(daemon.inbox.snapshot()).toEqual([])
  })
})
