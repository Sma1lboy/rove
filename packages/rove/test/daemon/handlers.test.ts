import { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { EngineEventLog } from "@sma1lboy/rove-daemon/daemon/activity/engine-events-log.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import type { DaemonHandlerContext } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { PromptBroker } from "@sma1lboy/rove-daemon/daemon/stores/prompt-broker.ts"
import { TabsStore } from "@sma1lboy/rove-daemon/daemon/stores/tabs-store.ts"
import { describe, expect, it } from "vitest"
import { TASK, dispatch, fakeCtx } from "./handler-test-context.ts"

describe("daemon handler registry", () => {
  describe("ui.reportEvent", () => {
    it("feeds valid UI kinds to the mod sink and rejects unknown kinds", async () => {
      const { ctx } = fakeCtx({ getTask: () => TASK })
      const seen: unknown[] = []
      ;(ctx as { mods?: unknown }).mods = {
        handleEngineReport: () => {},
        handleUiReport: (r: unknown) => seen.push(r),
      }
      await dispatch("ui.reportEvent", { kind: "file.opened", taskId: "t1", detail: { path: "/x.mp4" } }, ctx)
      expect(seen).toEqual([{ kind: "file.opened", taskId: "t1", detail: { path: "/x.mp4" } }])
      await expect(dispatch("ui.reportEvent", { kind: "task.created" }, ctx)).rejects.toThrow(/unknown ui event/)
    })

    it("sweeps the closed tab's activity ledger entry", async () => {
      const { ctx } = fakeCtx({ getTask: () => TASK })
      const bus = new DaemonEventBus()
      const activity = new DaemonActivityRegistry(bus, 60_000)
      ;(ctx as { activity: DaemonActivityRegistry }).activity = activity
      ;(ctx as { mods?: unknown }).mods = { handleEngineReport: () => {}, handleUiReport: () => {} }
      try {
        activity.report("t1", "turn-start", undefined, "tab-1")
        expect(activity.debugSnapshot().tabs.t1?.["tab-1"]?.state).toBe("running")

        await dispatch("ui.reportEvent", { kind: "tab.closed", taskId: "t1", detail: { tabId: "tab-1" } }, ctx)

        expect(activity.debugSnapshot().tabs.t1?.["tab-1"]).toBeUndefined()
        expect(activity.replaySnapshot()).toEqual([])
      } finally {
        activity.close()
      }
    })
  })

  describe("ui.prompt / ui.promptReply", () => {
    it("publishes the request and resolves with the reply (first answer wins)", async () => {
      const { ctx, rec } = fakeCtx({ getTask: () => TASK })
      ;(ctx as { prompts?: PromptBroker }).prompts = new PromptBroker()
      const pending = dispatch("ui.prompt", { title: "URL?", placeholder: "https://…" }, ctx)
      const published = rec.published.find((p) => p.channel === "ui.prompt")
      expect(published?.payload).toMatchObject({ title: "URL?", placeholder: "https://…" })
      const promptId = (published?.payload as { promptId: string }).promptId
      const ok = await dispatch("ui.promptReply", { promptId, value: "https://rove.dev" }, ctx)
      expect(ok).toEqual({ ok: true })
      expect(await pending).toEqual({ value: "https://rove.dev" })
      expect(await dispatch("ui.promptReply", { promptId, value: "late" }, ctx)).toEqual({ ok: false })
    })

    it("answers no-gui at once when no front-end subscribes to the prompt channel", async () => {
      const { ctx, rec } = fakeCtx({ getTask: () => TASK })
      ;(ctx as { prompts?: PromptBroker }).prompts = new PromptBroker()
      const headless = { ...ctx, daemon: { ...ctx.daemon, hasSubscribersFor: () => false } }
      await expect(dispatch("ui.prompt", { title: "name?" }, headless)).resolves.toEqual({
        cancelled: true,
        reason: "no-gui",
      })
      expect(rec.published.filter((p) => p.channel === "ui.prompt")).toHaveLength(0)
    })

    it("a value-less reply cancels, and unknown ids settle nothing", async () => {
      const { ctx, rec } = fakeCtx({ getTask: () => TASK })
      ;(ctx as { prompts?: PromptBroker }).prompts = new PromptBroker()
      const pending = dispatch("ui.prompt", { title: "name?" }, ctx)
      const promptId = (rec.published.find((p) => p.channel === "ui.prompt")?.payload as { promptId: string }).promptId
      expect(await dispatch("ui.promptReply", { promptId: "nope", value: "x" }, ctx)).toEqual({ ok: false })
      await dispatch("ui.promptReply", { promptId }, ctx)
      expect(await pending).toEqual({ cancelled: true, reason: "cancelled" })
    })
  })

  describe("engine.reportEvent lifecycle kinds", () => {
    it("buffers every kind, publishes engine.lifecycle for low-frequency ones, and skips the badge", async () => {
      const { ctx, rec } = fakeCtx({ getTask: () => TASK })
      const log = new EngineEventLog()
      ;(ctx as { engineEvents?: EngineEventLog }).engineEvents = log
      await dispatch("engine.reportEvent", { taskId: "t1", kind: "pre-compact" }, ctx)
      await dispatch("engine.reportEvent", { taskId: "t1", kind: "tool-post", detail: { tool: { name: "Bash" } } }, ctx)
      expect(rec.reported).toHaveLength(0)
      expect(rec.inboxRecords).toHaveLength(0)
      const lifecycle = rec.published.filter((p) => p.channel === "engine.lifecycle")
      expect(lifecycle).toHaveLength(1)
      expect(lifecycle[0]?.payload).toMatchObject({ taskId: "t1", kind: "pre-compact" })
      expect(rec.published.filter((p) => p.channel === "engine.event").map((p) => p.payload)).toMatchObject([
        { taskId: "t1", kind: "pre-compact" },
        { taskId: "t1", kind: "tool-post", detail: "Bash" },
      ])
      const res = (await dispatch("task.recentEvents", { taskId: "t1" }, ctx)) as { events: { kind: string }[] }
      expect(res.events.map((e) => e.kind)).toEqual(["pre-compact", "tool-post"])
    })
  })

  describe("tab.close", () => {
    it("publishes a tab.close event for a known task and rejects an unknown one", async () => {
      const { ctx, rec } = fakeCtx({ getTask: (id: string) => (id === "t1" ? TASK : undefined) })
      const before = Date.now()
      const result = await dispatch("tab.close", { taskId: "t1", title: "demo" }, ctx)
      expect(result).toEqual({ ok: true, clients: 1, reached: true })
      const event = rec.published[0] as { channel: string; payload: Record<string, unknown> }
      expect(event.channel).toBe("tab.close")
      expect(event.payload).toMatchObject({ taskId: "t1", title: "demo" })
      expect(event.payload.at as number).toBeGreaterThanOrEqual(before)
      const { ctx: ctx2 } = fakeCtx({ getTask: () => undefined })
      await expect(dispatch("tab.close", { taskId: "nope", title: "t" }, ctx2)).rejects.toThrow(/task not found/)
    })

    it("carries an explicit tabId through (pane-close --tab)", async () => {
      const { ctx, rec } = fakeCtx({ getTask: () => TASK })
      await dispatch("tab.close", { taskId: "t1", title: "demo", tabId: "tab-3" }, ctx)
      const event = rec.published[0] as { payload: Record<string, unknown> }
      expect(event.payload.tabId).toBe("tab-3")
    })
  })

  describe("terminalTab.close", () => {
    it("waits for an attached TUI to confirm the exact tab close", async () => {
      const { ctx, rec } = fakeCtx({ getTask: () => TASK })
      const pending = dispatch("terminalTab.close", { taskId: "t1", tabId: "tab-3" }, ctx)
      const event = rec.published[0] as { channel: string; payload: Record<string, unknown> }
      expect(event.channel).toBe("tab.close")
      expect(event.payload).toMatchObject({ kind: "terminal-tab", taskId: "t1", tabId: "tab-3" })
      const requestId = event.payload.requestId as string
      expect(await dispatch("terminalTab.closeReply", { requestId, closed: true }, ctx)).toEqual({ ok: true })
      expect(await pending).toEqual({ ok: true, handled: true })
      expect(await dispatch("terminalTab.closeReply", { requestId, closed: true }, ctx)).toEqual({ ok: false })
    })

    it("returns immediately for headless callers and rejects an unknown task", async () => {
      const { ctx, rec } = fakeCtx({ getTask: (id: string) => (id === "t1" ? TASK : undefined) })
      ;(ctx.daemon as { guiCount: () => number }).guiCount = () => 0
      await expect(dispatch("terminalTab.close", { taskId: "t1", tabId: "tab-1" }, ctx)).resolves.toEqual({
        ok: true,
        handled: false,
      })
      expect(rec.published).toHaveLength(0)
      await expect(dispatch("terminalTab.close", { taskId: "missing", tabId: "tab-1" }, ctx)).rejects.toThrow(
        /task not found/,
      )
    })
  })

  describe("tab.open", () => {
    it("publishes a tab.open event for a known task", async () => {
      const { ctx, rec } = fakeCtx({ getTask: (id: string) => (id === "t1" ? TASK : undefined) })
      const before = Date.now()
      const result = await dispatch("tab.open", { taskId: "t1", argv: ["sh", "-lc", "true"], title: "demo" }, ctx)
      expect(result).toEqual({ ok: true, clients: 1, reached: true })
      const event = rec.published[0] as { channel: string; payload: Record<string, unknown> }
      expect(event.channel).toBe("tab.open")
      expect(event.payload).toMatchObject({ taskId: "t1", argv: ["sh", "-lc", "true"], title: "demo" })
      expect(event.payload.at as number).toBeGreaterThanOrEqual(before)
    })

    it("rejects an unknown task and a malformed argv", async () => {
      const { ctx } = fakeCtx({ getTask: () => undefined })
      await expect(dispatch("tab.open", { taskId: "nope", argv: ["x"], title: "t" }, ctx)).rejects.toThrow(
        /task not found/,
      )
      const { ctx: ctx2 } = fakeCtx({ getTask: () => TASK })
      await expect(dispatch("tab.open", { taskId: "t1", argv: [], title: "t" }, ctx2)).rejects.toThrow(/argv/)
    })

    it("carries an explicit tabId through (pane-open --tab)", async () => {
      const { ctx, rec } = fakeCtx({ getTask: () => TASK })
      await dispatch("tab.open", { taskId: "t1", argv: ["x"], title: "t", tabId: "tab-3" }, ctx)
      const event = rec.published[0] as { payload: Record<string, unknown> }
      expect(event.payload.tabId).toBe("tab-3")
    })
  })

  describe("session.deliver", () => {
    const withOutcome = (ctx: DaemonHandlerContext, outcome: unknown): DaemonHandlerContext =>
      ({
        ...ctx,
        runtime: { ...ctx.runtime, deliverPromptToLiveEngineTabDetailed: async () => outcome },
      }) as DaemonHandlerContext

    it("reports the paste it actually performed, and does NOT also broadcast it", async () => {
      const { ctx, rec } = fakeCtx({ getTask: (id: string) => (id === "t1" ? TASK : undefined) })
      const result = await dispatch(
        "session.deliver",
        { taskId: "t1", text: "hi", tabId: "tab-2" },
        withOutcome(ctx, { outcome: "delivered", tabId: "tab-2" }),
      )
      expect(result).toEqual({ ok: true, delivered: true, tabId: "tab-2", clients: 1 })
      expect(rec.published).toHaveLength(0)
    })

    it("does not hand the text to an open window when it is already typed into the session", async () => {
      const { ctx, rec } = fakeCtx({ getTask: (id: string) => (id === "t1" ? TASK : undefined) })
      const typed = Promise.reject(Object.assign(new Error("Enter failed"), { code: "TYPED_NOT_SENT" }))
      await expect(
        dispatch("session.deliver", { taskId: "t1", text: "hi", tabId: "tab-2" }, withOutcome(ctx, typed)),
      ).rejects.toThrow("Enter failed")
      expect(rec.published).toHaveLength(0)
    })

    it("falls back to the broadcast when no hosted session answers", async () => {
      const { ctx, rec } = fakeCtx({ getTask: (id: string) => (id === "t1" ? TASK : undefined) })
      const result = await dispatch(
        "session.deliver",
        { taskId: "t1", text: "hi", tabId: "tab-2" },
        withOutcome(ctx, { outcome: "no-session" }),
      )
      expect(result).toEqual({ ok: true, delivered: false, reason: "broadcast", clients: 1 })
      const event = rec.published[0] as { channel: string; payload: Record<string, unknown> }
      expect(event.channel).toBe("session.deliver")
      expect(event.payload).toMatchObject({ taskId: "t1", text: "hi", tabId: "tab-2", source: "dispatcher" })
    })
  })

  describe("notice.send", () => {
    it("publishes a notice.event with a stamped `at` and the default kind", async () => {
      const { ctx, rec } = fakeCtx()
      const before = Date.now()
      const result = await dispatch("notice.send", { title: "build done" }, ctx)
      expect(result).toEqual({ ok: true, clients: 1 })
      expect(rec.published).toHaveLength(1)
      const event = rec.published[0] as { channel: string; payload: Record<string, unknown> }
      expect(event.channel).toBe("notice.event")
      expect(event.payload.title).toBe("build done")
      expect(event.payload.kind).toBe("done")
      expect(event.payload.taskId).toBeUndefined()
      expect(typeof event.payload.at).toBe("number")
      expect(event.payload.at as number).toBeGreaterThanOrEqual(before)
    })

    it("carries kind/taskId/source through when valid", async () => {
      const { ctx, rec } = fakeCtx({ getTask: (id: string) => (id === "t1" ? TASK : undefined) })
      await dispatch(
        "notice.send",
        { title: "needs a decision", kind: "needs_input", taskId: "t1", source: "api" },
        ctx,
      )
      const payload = (rec.published[0] as { payload: Record<string, unknown> }).payload
      expect(payload.kind).toBe("needs_input")
      expect(payload.taskId).toBe("t1")
      expect(payload.source).toBe("api")
    })

    it("marks a --push notice for phones, names the sender, and throttles a noisy sender without dropping the toast", async () => {
      const { ctx, rec } = fakeCtx({
        getTask: (id: string) => (id === "bot1" ? { ...TASK, title: "Tech Radar" } : undefined),
      })
      const first = await dispatch("notice.send", { title: "radar", push: true, fromTaskId: "bot1" }, ctx)
      expect(first).toEqual({ ok: true, clients: 1, pushed: true })
      expect((rec.published[0] as { payload: Record<string, unknown> }).payload).toMatchObject({
        source: "Tech Radar",
        push: true,
      })
      for (let i = 1; i < 6; i++)
        await dispatch("notice.send", { title: `radar ${i}`, push: true, fromTaskId: "bot1" }, ctx)
      const over = await dispatch("notice.send", { title: "radar 7", push: true, fromTaskId: "bot1" }, ctx)
      expect(over).toMatchObject({ ok: true, pushed: false, throttled: expect.stringContaining("6 pushes per sender") })
      const last = (rec.published.at(-1) as { payload: Record<string, unknown> }).payload
      expect(last.title).toBe("radar 7")
      expect(last.push).toBeUndefined()
      await expect(
        dispatch("notice.send", { title: "other bot", push: true, source: "Service Watch" }, ctx),
      ).resolves.toMatchObject({ pushed: true })
      await expect(dispatch("notice.send", { title: "toast only" }, ctx)).resolves.toEqual({ ok: true, clients: 1 })
    })

    it("rejects an empty kind and an unknown task", async () => {
      const { ctx, rec } = fakeCtx({ getTask: () => undefined })
      await expect(dispatch("notice.send", { title: "x", kind: "  " }, ctx)).rejects.toThrow(
        "kind must be a non-empty string",
      )
      await expect(dispatch("notice.send", { title: "x", taskId: "nope" }, ctx)).rejects.toThrow("task not found: nope")
      expect(rec.published).toHaveLength(0)
    })
  })

  describe("broadcast reach (clients)", () => {
    it("tab.open / tab.close / notice.send report clients: 0 when nothing is attached", async () => {
      const { ctx } = fakeCtx({ getTask: () => TASK })
      ;(ctx.daemon as { clientCount: () => number }).clientCount = () => 0
      await expect(dispatch("tab.open", { taskId: "t1", argv: ["x"], title: "t" }, ctx)).resolves.toMatchObject({
        ok: true,
        clients: 0,
      })
      await expect(dispatch("tab.close", { taskId: "t1", title: "t" }, ctx)).resolves.toMatchObject({
        ok: true,
        clients: 0,
      })
      await expect(dispatch("notice.send", { title: "t" }, ctx)).resolves.toEqual({ ok: true, clients: 0 })
    })

    it("tab.open / tab.close report reached: false when no subscriber takes the channel", async () => {
      const { ctx } = fakeCtx({ getTask: () => TASK })
      const headless = { ...ctx, daemon: { ...ctx.daemon, hasSubscribersFor: () => false } }
      await expect(dispatch("tab.open", { taskId: "t1", argv: ["x"], title: "t" }, headless)).resolves.toEqual({
        ok: true,
        clients: 1,
        reached: false,
      })
      await expect(dispatch("tab.close", { taskId: "t1", title: "t" }, headless)).resolves.toEqual({
        ok: true,
        clients: 1,
        reached: false,
      })
    })
  })

  describe("engine.reportEvent (payload contract pinned — the activity hooks depend on it)", () => {
    it("maps cwd → task and folds the coerced detail into the activity registry", async () => {
      const { ctx, rec } = fakeCtx({ listTasks: () => [TASK] })
      const result = await dispatch(
        "engine.reportEvent",
        {
          kind: "awaiting-input",
          cwd: `${TASK.worktreePath}/src/deep`,
          detail: { waiting: "permission", junk: 1 },
        },
        ctx,
      )
      expect(result).toEqual({})
      expect(rec.reported).toEqual([{ taskId: "t1", kind: "awaiting-input", detail: { waiting: "permission" } }])
    })

    it("an explicit taskId wins over cwd resolution", async () => {
      const { ctx, rec } = fakeCtx({ listTasks: () => [TASK] })
      await dispatch(
        "engine.reportEvent",
        { kind: "turn-complete", taskId: "direct", tabId: "tab-3", cwd: TASK.worktreePath },
        ctx,
      )
      expect(rec.reported).toEqual([{ taskId: "direct", kind: "turn-complete", detail: undefined }])
      expect(rec.inboxRecords).toEqual([{ taskId: "direct", kind: "turn-complete", detail: undefined, tabId: "tab-3" }])
    })

    it("an unmatched cwd is silently dropped (returns {} with no report)", async () => {
      const { ctx, rec } = fakeCtx({ listTasks: () => [TASK] })
      await expect(
        dispatch("engine.reportEvent", { kind: "turn-start", cwd: "/somewhere/else" }, ctx),
      ).resolves.toEqual({})
      expect(rec.reported).toEqual([])
      expect(rec.inboxRecords).toEqual([])
    })

    it("rejects an unknown kind and a missing kind with the exact wording", async () => {
      const { ctx } = fakeCtx()
      await expect(dispatch("engine.reportEvent", { kind: "explode" }, ctx)).rejects.toThrow(
        "unknown engine event kind: explode",
      )
      await expect(dispatch("engine.reportEvent", { cwd: "/x" }, ctx)).rejects.toThrow("kind is required")
    })

    describe("persists the hook's session id onto the reporting engine tab", () => {
      const seeded = (taskId: string, rows: Array<Record<string, unknown>>, orch: Record<string, unknown> = {}) => {
        const made = fakeCtx(orch)
        const tabs = new TabsStore(undefined, made.ctx.bus)
        const ctx: DaemonHandlerContext = { ...made.ctx, tabs }
        tabs.apply(taskId, [{ op: "seed", state: { tabs: rows as never, nextOrdinal: 9, activeId: "tab-1" } }])
        return { ctx, rec: made.rec, tabs }
      }
      const report = (ctx: DaemonHandlerContext, payload: Record<string, unknown>) =>
        dispatch("engine.reportEvent", { kind: "turn-start", ...payload }, ctx)

      it("fills an absent id, follows a changed one, and leaves an unchanged one alone", async () => {
        const { ctx, rec, tabs } = seeded("t1", [{ id: "tab-1", ordinal: 1, kind: "engine" }])
        await report(ctx, { taskId: "t1", tabId: "tab-1", sessionId: "s-1", engine: "claude" })
        expect(tabs.get("t1").state?.tabs[0]).toMatchObject({ sessionId: "s-1", spawned: true })

        const rev = tabs.get("t1").rev
        const announced = () => rec.published.filter((p) => p.channel !== "engine.event").length
        const before = announced()
        await report(ctx, { taskId: "t1", tabId: "tab-1", sessionId: "s-1", engine: "claude" })
        expect(tabs.get("t1").rev).toBe(rev)
        expect(announced()).toBe(before)

        await report(ctx, { taskId: "t1", tabId: "tab-1", sessionId: "s-2", engine: "claude" })
        expect(tabs.get("t1").state?.tabs[0]).toMatchObject({ sessionId: "s-2", spawned: true })
      })

      it("never creates a row, and never writes a shell tab or a cwd-matched guess", async () => {
        const { ctx, tabs } = seeded(
          "t1",
          [
            { id: "tab-1", ordinal: 1, kind: "engine" },
            { id: "tab-2", ordinal: 2, kind: "shell" },
          ],
          { listTasks: () => [{ id: "t1", worktreePath: "/repo" }] },
        )
        await report(ctx, { taskId: "t1", tabId: "tab-7", sessionId: "s-1", engine: "claude" })
        await report(ctx, { taskId: "t1", tabId: "tab-2", sessionId: "s-1", engine: "claude" })
        await report(ctx, { cwd: "/repo", tabId: "tab-1", sessionId: "s-1", engine: "claude" })
        const rows = tabs.get("t1").state?.tabs ?? []
        expect(rows.map((r) => r.id)).toEqual(["tab-1", "tab-2"])
        expect(rows.some((r) => "sessionId" in r)).toBe(false)
      })

      it("ignores a report from another vendor's engine nested in the tab, and an untagged one", async () => {
        const { ctx, tabs } = seeded("t1", [
          { id: "tab-1", ordinal: 1, kind: "engine" },
          { id: "tab-2", ordinal: 2, kind: "engine", vendor: "codex" },
        ])
        await report(ctx, { taskId: "t1", tabId: "tab-1", sessionId: "codex-id", engine: "codex" })
        await report(ctx, { taskId: "t1", tabId: "tab-1", sessionId: "legacy-id" })
        await report(ctx, { taskId: "t1", tabId: "tab-2", sessionId: "claude-id", engine: "claude" })
        expect(tabs.get("t1").state?.tabs.some((r) => "sessionId" in r)).toBe(false)

        await report(ctx, { taskId: "t1", tabId: "tab-2", sessionId: "codex-id", engine: "codex" })
        expect(tabs.get("t1").state?.tabs[1]).toMatchObject({ sessionId: "codex-id", spawned: true })
      })

      it("lands on the migrated child that owns the parent-keyed PTY, not the parent", async () => {
        const { ctx, tabs } = seeded("child", [{ id: "tab-3", ordinal: 3, kind: "engine" }], {
          listTasks: () => [
            { id: "parent", worktreePath: "/p" },
            { id: "child", worktreePath: "/p", ptyAlias: { taskId: "parent", tabId: "tab-3" } },
          ],
        })
        tabs.apply("parent", [
          { op: "seed", state: { tabs: [{ id: "tab-3", ordinal: 3, kind: "engine" }] as never, nextOrdinal: 4 } },
        ])
        await report(ctx, { taskId: "parent", tabId: "tab-3", sessionId: "s-9", engine: "claude" })
        expect(tabs.get("child").state?.tabs[0]).toMatchObject({ sessionId: "s-9", spawned: true })
        expect(tabs.get("parent").state?.tabs[0]).not.toHaveProperty("sessionId")
      })
    })
  })

  describe("active-task focus channel", () => {
    it("task.setActive publishes the active-task channel after the orchestrator call", async () => {
      const active: Array<string | null> = []
      const { ctx, rec } = fakeCtx({
        setActiveTask: async (id: string | null) => {
          active.push(id)
        },
      })
      await expect(dispatch("task.setActive", { taskId: "t1" }, ctx)).resolves.toEqual({})
      await expect(dispatch("task.setActive", {}, ctx)).resolves.toEqual({})
      expect(active).toEqual(["t1", null])
      expect(rec.published).toEqual([
        { channel: "active-task", payload: { taskId: "t1" } },
        { channel: "active-task", payload: { taskId: null } },
      ])
    })
  })
})
