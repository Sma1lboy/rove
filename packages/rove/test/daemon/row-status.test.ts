import { deriveTaskActivity } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { RowStatusStore, type StatusSession } from "@sma1lboy/rove-daemon/daemon/stores/row-status-store.ts"
import { tabStatus, taskStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { describe, expect, it, vi } from "vitest"
import { rowStatusGlyph } from "../../src/lib/row-status-glyph"

const glyphs = { spinner: ["⠋", "⠙"], idle: "○", unseen: "●", needsInput: "?", attention: "!", rateLimited: "◷" }

describe("tab status", () => {
  it.each([false, true])("agrees with the ledger for dead tab and newer completion, viewed=%s", (viewed) => {
    const dead = { state: "dead", at: 1 } as const
    const completed = { state: "turn_complete", at: 3 } as const
    const row = taskStatus(
      { "tab-1": tabStatus({ activity: dead, viewed: false, session: { alive: true, restored: false } }) },
      { tabless: tabStatus({ activity: completed, pending: completed, viewed }) },
    )
    expect(row).toMatchObject({ kind: "attention", reason: "dead", state: "dead" })
    expect(deriveTaskActivity([dead, completed])?.state).toBe(row.state)
  })

  it.each([
    ["running", "dead"],
    ["running", "permission_needed"],
    ["permission_needed", "error"],
    ["permission_needed", "dead"],
    ["permission_needed", "rate_limited"],
    ["permission_needed", "turn_complete"],
  ] as const)("keeps %s above a newer %s in both folds", (winner, loser) => {
    const older = { state: winner, at: 1 }
    const newer = { state: loser, at: 3 }
    const row = taskStatus({
      "tab-1": tabStatus({ activity: older, pending: older, viewed: false }),
      "tab-2": tabStatus({ activity: newer, pending: newer, viewed: false }),
    })
    expect(row.state).toBe(winner)
    expect(deriveTaskActivity([older, newer])?.state).toBe(row.state)
  })

  it("broken outranks running; running outranks a question; a question outranks unseen", () => {
    const running = { activity: { state: "running" as const, at: 5 }, viewed: false }
    expect(tabStatus({ activity: { state: "error", at: 5 }, viewed: false })).toMatchObject({
      kind: "attention",
      reason: "error",
    })
    expect(tabStatus(running).kind).toBe("running")
    expect(
      tabStatus({
        activity: { state: "permission_needed", at: 5 },
        pending: { state: "turn_complete", at: 4 },
        viewed: false,
      }).kind,
    ).toBe("needs-input")
  })

  it("unseen is an inbox episode nobody is looking at", () => {
    const done = { activity: { state: "turn_complete" as const, at: 5 }, pending: { state: "turn_complete", at: 5 } }
    expect(tabStatus({ ...done, viewed: false }).kind).toBe("unseen")
    expect(tabStatus({ ...done, viewed: true }).kind).toBe("idle")
    expect(tabStatus({ activity: done.activity, viewed: false }).kind).toBe("idle")
  })

  it("an answered question stops showing until the engine reports again", () => {
    const asking = { activity: { state: "permission_needed" as const, at: 5 }, viewed: false }
    expect(tabStatus({ ...asking, handledAt: 6 }).kind).toBe("idle")
    expect(tabStatus({ ...asking, handledAt: 4 }).kind).toBe("needs-input")
  })

  it("the task row takes the most urgent tab; a job or a deletion wins", () => {
    const tabs = {
      "tab-1": tabStatus({ activity: { state: "running", at: 1 }, viewed: false }),
      "tab-2": tabStatus({ activity: { state: "permission_needed", at: 2 }, viewed: false }),
    }
    expect(taskStatus(tabs).kind).toBe("running")
    expect(taskStatus(tabs, { job: { at: 3 } })).toMatchObject({ kind: "busy", reason: "job" })
    expect(taskStatus(tabs, { deletion: { failed: true, at: 3 } })).toMatchObject({
      kind: "attention",
      reason: "delete_failed",
    })
  })
})

describe("one glyph mapping for every client", () => {
  it("maps kinds to the glyph set and the shared tones", () => {
    expect(rowStatusGlyph({ kind: "running", since: 0 }, glyphs, 1)).toEqual({
      glyph: "⠙",
      tone: "accent",
      spinning: true,
    })
    expect(rowStatusGlyph({ kind: "needs-input", since: 0 }, glyphs).glyph).toBe("?")
    expect(rowStatusGlyph({ kind: "attention", reason: "rate_limited", since: 0 }, glyphs)).toEqual({
      glyph: "!",
      tone: "error",
      spinning: false,
    })
    expect(rowStatusGlyph({ kind: "attention", reason: "rate_limited", autoResumes: true, since: 0 }, glyphs)).toEqual({
      glyph: "◷",
      tone: "muted",
      spinning: false,
    })
    expect(rowStatusGlyph({ kind: "attention", reason: "dead", since: 0 }, glyphs).tone).toBe("error")
    expect(rowStatusGlyph({ kind: "unseen", since: 0 }, glyphs).glyph).toBe("●")
    expect(rowStatusGlyph(undefined, glyphs)).toEqual({ glyph: "○", tone: "muted", spinning: false })
  })
})

describe("the store", () => {
  function harness(sessions: StatusSession[] = [], tabIdsOf?: (taskId: string) => readonly string[] | null) {
    vi.useFakeTimers()
    const sinks = new Set<(e: { channel: string; payload: unknown }) => void>()
    const published: { tasks: Record<string, unknown>; rev: number }[] = []
    const reads: string[] = []
    const drops: string[] = []
    const bus = {
      publish: (channel: string, payload: unknown) => {
        if (channel === "row.status") published.push(payload as never)
        for (const s of sinks) s({ channel, payload })
      },
      onPublish: (sink: (e: { channel: string; payload: unknown }) => void) => {
        sinks.add(sink)
        return () => sinks.delete(sink)
      },
      snapshot: () => [],
    }
    const store = new RowStatusStore({
      bus: bus as never,
      listSessions: async () => sessions,
      readEpisode: async (taskId, tabId) => void reads.push(`${taskId}:${tabId}`),
      dropEpisode: async (taskId, tabId) => void drops.push(`${taskId}:${tabId}`),
      anyGui: () => true,
      now: () => 1000,
      ...(tabIdsOf ? { tabIdsOf } : {}),
    })
    const emit = (channel: string, payload: unknown) => bus.publish(channel, payload)
    emit("task.snapshot", { tasks: [{ id: "t", repo: "/r" }] })
    const latest = () =>
      published.at(-1)?.tasks.t as {
        task: { kind: string }
        tabs: Record<string, { kind: string; alive: boolean; restored: boolean }>
      }
    return {
      store,
      emit,
      latest,
      reads,
      drops,
      flush: async () => {
        await vi.advanceTimersByTimeAsync(100)
      },
    }
  }

  it("publishes per-tab status from the ledger, the inbox and the PTY host", async () => {
    const { store, emit, latest, flush } = harness([{ key: "t::tab-2", alive: false, restored: true }])
    emit("engine-state", { taskId: "t", tabId: "tab-1", state: "turn_complete", at: 10 })
    emit("attention.inbox", { items: [{ taskId: "t", tabId: "tab-1", state: "turn_complete", at: 10, unread: true }] })
    await flush()
    expect(latest().tabs["tab-1"]?.kind).toBe("unseen")
    expect(latest().tabs["tab-2"]).toMatchObject({ kind: "idle", restored: true })
    emit("attention.inbox", {
      items: [
        { taskId: "t", tabId: "tab-1", state: "turn_complete", at: 10, unread: true },
        { taskId: "t", tabId: "tab-2", state: "restored", at: 20, unread: true },
      ],
    })
    await flush()
    expect(latest().tabs["tab-2"]).toMatchObject({ kind: "attention", restored: true })
    expect(latest().task.kind).toBe("attention")
    store.close()
    vi.useRealTimers()
  })

  it("acking an Inbox episode clears the rail's mark until the engine reports again", async () => {
    const { store, emit, latest, flush } = harness()
    const dead = { taskId: "t", tabId: "tab-1", state: "dead", at: 10, unread: true }
    emit("engine-state", { taskId: "t", tabId: "tab-1", state: "dead", at: 10 })
    emit("attention.inbox", { items: [dead] })
    await flush()
    expect(latest().tabs["tab-1"]?.kind).toBe("attention")
    emit("attention.inbox", { items: [] })
    await flush()
    expect(latest().task.kind).toBe("idle")
    emit("engine-state", { taskId: "t", tabId: "tab-1", state: "error", at: 2000 })
    await flush()
    expect(latest().tabs["tab-1"]?.kind).toBe("attention")
    store.close()
    vi.useRealTimers()
  })

  it("a viewer reads a tab and leaving does not make it unseen again", async () => {
    const { store, emit, latest, reads, flush } = harness()
    emit("engine-state", { taskId: "t", tabId: "tab-1", state: "turn_complete", at: 10 })
    emit("attention.inbox", { items: [{ taskId: "t", tabId: "tab-1", state: "turn_complete", at: 10, unread: true }] })
    store.setViewing(7, "", "t", "tab-1")
    await flush()
    expect(reads).toEqual(["t:tab-1"])
    emit("attention.inbox", { items: [{ taskId: "t", tabId: "tab-1", state: "turn_complete", at: 10, unread: false }] })
    expect(latest().tabs["tab-1"]?.kind).toBe("idle")
    store.dropClient(7)
    await flush()
    expect(latest().tabs["tab-1"]?.kind).toBe("idle")
    store.close()
    vi.useRealTimers()
  })

  it("a bot's finished reply leaves the inbox once its chat is on screen, read or not, while a session's stays for review", async () => {
    const { store, emit, reads, drops, flush } = harness()
    const done = (taskId: string, unread: boolean) => ({
      taskId,
      tabId: "tab-1",
      state: "turn_complete",
      at: 10,
      unread,
    })
    emit("task.snapshot", {
      tasks: [
        { id: "t", repo: "/r" },
        { id: "bot", repo: "/bots/scout", connector: "bot" },
      ],
    })
    emit("attention.inbox", { items: [done("t", false), done("bot", true)] })
    await flush()
    expect([reads, drops]).toEqual([[], []])
    store.setViewing(8, "", "t", "tab-1")
    store.setViewing(7, "", "bot", "tab-1")
    await flush()
    expect([reads, drops]).toEqual([[], ["bot:tab-1"]])
    emit("attention.inbox", { items: [done("bot", false)] })
    await flush()
    expect(drops).toEqual(["bot:tab-1", "bot:tab-1"])
    emit("attention.inbox", { items: [{ ...done("bot", true), state: "error" }] })
    await flush()
    expect([reads, drops]).toEqual([["bot:tab-1"], ["bot:tab-1", "bot:tab-1"]])
    store.close()
    vi.useRealTimers()
  })

  it("a tab the tab store no longer lists drops out of the row, whatever the ledger still holds", async () => {
    let listed = ["tab-1", "tab-2"]
    const { store, emit, latest, flush } = harness([], () => listed)
    emit("engine-state", { taskId: "t", tabId: "tab-1", state: "running", at: 10 })
    emit("engine-state", { taskId: "t", tabId: "tab-2", state: "error", at: 11 })
    await flush()
    expect(Object.keys(latest().tabs).sort()).toEqual(["tab-1", "tab-2"])
    listed = ["tab-1"]
    emit("tabs.changed", { taskId: "t", state: null, rev: 2, at: 12 })
    await flush()
    expect(Object.keys(latest().tabs)).toEqual(["tab-1"])
    expect(latest().task.kind).toBe("running")
    store.close()
    vi.useRealTimers()
  })

  it("marks rate_limited autoResumes only while task.quotaResume.resumeAt is in the future", async () => {
    const { store, emit, latest, flush } = harness()
    emit("engine-state", { taskId: "t", tabId: "tab-1", state: "rate_limited", at: 10 })
    await flush()
    expect(latest().task).toMatchObject({ kind: "attention", reason: "rate_limited" })
    expect((latest().task as { autoResumes?: boolean }).autoResumes).toBeUndefined()

    emit("task.snapshot", {
      tasks: [
        {
          id: "t",
          repo: "/r",
          quotaResume: { resumeAt: new Date(5000).toISOString(), requestedAt: new Date(10).toISOString() },
        },
      ],
    })
    await flush()
    expect(latest().task).toMatchObject({ kind: "attention", reason: "rate_limited", autoResumes: true })

    emit("task.snapshot", {
      tasks: [
        {
          id: "t",
          repo: "/r",
          quotaResume: { resumeAt: new Date(500).toISOString(), requestedAt: new Date(10).toISOString() },
        },
      ],
    })
    await flush()
    expect((latest().task as { autoResumes?: boolean }).autoResumes).toBeUndefined()
    store.close()
    vi.useRealTimers()
  })
})
