import { execSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { OpenTurns } from "@sma1lboy/rove-daemon/daemon/activity/open-turns.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { describe, expect, it } from "vitest"
import { TASK, dispatch, fakeCtx } from "./handler-test-context.ts"

const PARENT = { ...TASK, id: "p" } as Task
const CHILD = { ...TASK, id: "c", parentTaskId: "p" } as Task
const GRANDCHILD = { ...TASK, id: "g", parentTaskId: "c" } as Task
const OTHER = { ...TASK, id: "o" } as Task
const MAIN = { ...TASK, id: "m", kind: "dir" } as Task
const CHECKOUT = { ...TASK, id: "w", worktreeOnly: true, dispatcher: { taskId: "o", tabId: "tab-1" } } as Task
const TASKS = [PARENT, CHILD, GRANDCHILD, OTHER, MAIN, CHECKOUT]

function archiveCtx(states: Record<string, string> = {}) {
  const calls: Array<[string, boolean]> = []
  const stopped: string[] = []
  const promoted: string[] = []
  const { ctx } = fakeCtx({
    listTasks: () => TASKS,
    getTask: (id: string) => TASKS.find((t) => t.id === id),
    setArchived: async (id: string, archived: boolean) => {
      calls.push([id, archived])
    },
    promoteChildren: async (id: string) => {
      promoted.push(id)
    },
  })
  const activity = { ...ctx.activity, stateOf: (id: string) => states[id] } as unknown as typeof ctx.activity
  const runtime = {
    ...ctx.runtime,
    tearDownTaskSession: async (id: string) => {
      stopped.push(id)
    },
  } as typeof ctx.runtime
  const withActivity = { ...ctx, activity, runtime }
  return { ctx: withActivity, calls, stopped, promoted }
}

describe("task.archive", () => {
  it("ends the turn and the working state at once, for archiving and for a closed tab", async () => {
    const activity = new DaemonActivityRegistry(new DaemonEventBus())
    const root = mkdtempSync(join(tmpdir(), "rove-archive-turn-"))
    const openTurns = new OpenTurns({
      path: join(root, "turns.json"),
      hostPid: async () => null,
      hostGone: async () => false,
      resumable: () => true,
      onInterrupted: async () => {},
    })
    try {
      const ctx = { ...archiveCtx().ctx, activity, openTurns }
      for (const id of ["o", "g"]) {
        activity.report(id, "turn-start", undefined, "tab-1")
        await openTurns.report(id, "tab-1", "turn-start")
      }
      await dispatch("task.archive", { taskId: "g", archived: true, force: true }, ctx)
      expect(openTurns.list().map((turn) => turn.taskId)).toEqual(["o"])
      expect(activity.stateOf("g", "tab-1") ?? "idle").toBe("idle")
      await dispatch("ui.reportEvent", { kind: "tab.closed", taskId: "o", detail: { tabId: "tab-1" } }, ctx)
      expect(openTurns.list()).toEqual([])
      expect(activity.stateOf("o", "tab-1") ?? "idle").toBe("idle")
    } finally {
      activity.close()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it("archives the task and every descendant, deepest first, and nothing else", async () => {
    const { ctx, calls } = archiveCtx()
    await expect(dispatch("task.archive", { taskId: "p", archived: true }, ctx)).resolves.toEqual({
      archived: ["g", "c", "p"],
      changed: ["g", "c", "p"],
    })
    expect(calls).toEqual([
      ["g", true],
      ["c", true],
      ["p", true],
    ])
  })

  it("with promote, archives the task alone and moves its children up, still running", async () => {
    const { ctx, calls, stopped, promoted } = archiveCtx({ g: "running" })
    await expect(dispatch("task.archive", { taskId: "p", archived: true, promote: true }, ctx)).resolves.toEqual({
      archived: ["p"],
      changed: ["p"],
      promoted: ["c"],
    })
    expect(promoted).toEqual(["p"])
    expect(calls).toEqual([["p", true]])
    expect(stopped).toEqual(["p"])
  })

  it("keeps a bot's conversations with the bot when its other children move up", async () => {
    const chat = { ...TASK, id: "chat", parentTaskId: "p", connector: "bot-chat" } as Task
    const { ctx, calls } = archiveCtx()
    const orch = { ...ctx.orch, listTasks: () => [...TASKS, chat] } as typeof ctx.orch
    const reply = await dispatch("task.archive", { taskId: "p", archived: true, promote: true }, { ...ctx, orch })
    expect(reply).toMatchObject({ promoted: ["c"] })
    expect(calls).toEqual(
      expect.arrayContaining([
        ["p", true],
        ["chat", true],
      ]),
    )
    expect(calls).toHaveLength(2)
  })

  it("undoing a promote restores the task first, then puts the named children back", async () => {
    const { ctx, calls } = archiveCtx()
    const orch = {
      ...ctx.orch,
      adoptChildren: async (id: string, ids: readonly string[]) => {
        calls.push([`${id}<${ids.join()}`, true])
      },
    } as typeof ctx.orch
    await dispatch("task.archive", { taskId: "p", archived: false, only: ["p"], adopt: ["c"] }, { ...ctx, orch })
    expect(calls).toEqual([
      ["p", false],
      ["p<c", true],
    ])
  })

  it("takes along a bare checkout the task cut, which has no row to archive it from", async () => {
    const { ctx } = archiveCtx()
    await expect(dispatch("task.archive", { taskId: "o", archived: true }, ctx)).resolves.toEqual({
      archived: ["w", "o"],
      changed: ["w", "o"],
    })
  })

  it("ends the sessions of every task it archives", async () => {
    const { ctx, stopped } = archiveCtx()
    await dispatch("task.archive", { taskId: "p", archived: true }, ctx)
    expect(stopped).toEqual(["g", "c", "p"])
  })

  it("restores the subtree the same way, and stops nothing", async () => {
    const { ctx, calls, stopped } = archiveCtx()
    await dispatch("task.archive", { taskId: "c", archived: false }, ctx)
    expect(calls).toEqual([
      ["g", false],
      ["c", false],
    ])
    expect(stopped).toEqual([])
  })

  it.each(["running", "permission_needed"])(
    "refuses with TASK_BUSY while an engine in the subtree is %s, and writes nothing",
    async (state) => {
      const { ctx, calls, stopped } = archiveCtx({ g: state })
      await expect(dispatch("task.archive", { taskId: "p", archived: true }, ctx)).rejects.toThrow(
        /^TASK_BUSY: .*\bg\b/,
      )
      expect(calls).toEqual([])
      expect(stopped).toEqual([])
    },
  )

  it("ignores busy engines outside the subtree and idle or finished ones inside it", async () => {
    const { ctx, calls } = archiveCtx({ o: "running", c: "idle", g: "error" })
    await dispatch("task.archive", { taskId: "p", archived: true }, ctx)
    expect(calls.map(([id]) => id)).toEqual(["g", "c", "p"])
  })

  it("archives a busy subtree when force is passed, and restoring never checks", async () => {
    const forced = archiveCtx({ p: "running" })
    await dispatch("task.archive", { taskId: "p", archived: true, force: true }, forced.ctx)
    expect(forced.calls).toHaveLength(3)
    const restore = archiveCtx({ p: "running" })
    await dispatch("task.archive", { taskId: "p", archived: false }, restore.ctx)
    expect(restore.calls).toHaveLength(3)
  })

  it("archives a project checkout session like any other and refuses an unknown task", async () => {
    const main = archiveCtx()
    expect(await dispatch("task.archive", { taskId: "m", archived: true }, main.ctx)).toEqual({
      archived: ["m"],
      changed: ["m"],
    })
    const { ctx, calls } = archiveCtx()
    await expect(dispatch("task.archive", { taskId: "nope", archived: true }, ctx)).rejects.toThrow(
      "task not found: nope",
    )
    expect(calls).toEqual([])
  })

  it("requires a boolean archived", async () => {
    const { ctx } = archiveCtx()
    await expect(dispatch("task.archive", { taskId: "p" }, ctx)).rejects.toThrow("archived must be a boolean")
  })

  it("refuses while a question is open or a prompt is queued in the subtree", async () => {
    const { ctx, calls } = archiveCtx()
    const gates = { list: ({ taskId }: { taskId: string }) => (taskId === "g" ? [{}] : []) } as never
    await expect(dispatch("task.archive", { taskId: "p", archived: true }, { ...ctx, gates })).rejects.toThrow(
      /^TASK_BUSY: .*\bg\b/,
    )
    const promptQueue = { list: (id: string) => (id === "c" ? [{}] : []) } as never
    await expect(dispatch("task.archive", { taskId: "p", archived: true }, { ...ctx, promptQueue })).rejects.toThrow(
      /^TASK_BUSY: .*\bc\b/,
    )
    expect(calls).toEqual([])
  })

  it("preflight says what is live, what is busy and which engine could not reopen its conversation", async () => {
    const { ctx, calls } = archiveCtx({ c: "running" })
    const tab = { id: "tab-1", kind: "engine", spawned: true, vendor: "claude" }
    const byId: Record<string, object> = { p: { ...tab, sessionId: "s" }, g: tab }
    const tabs = { get: (id: string) => ({ state: byId[id] ? { tabs: [byId[id]] } : null, rev: 0 }) } as never
    const alive = { tabs: { "tab-1": { alive: true } } }
    const rowStatus = { list: () => ({ tasks: { p: alive, g: alive }, rev: 0 }) } as never
    await expect(
      dispatch("task.archivePreflight", { taskIds: ["p", "c"] }, { ...ctx, tabs, rowStatus }),
    ).resolves.toEqual({
      tasks: [
        { taskId: "g", live: 1, backgroundUnknown: true, lost: true },
        { taskId: "c", live: 0, blocked: "working" },
        { taskId: "p", live: 1 },
      ],
    })
    expect(calls).toEqual([])
    const claude = { ...ctx, tabs, rowStatus }
    const checks = [async () => true, async () => Promise.reject(new Error("unreadable"))]
    for (const [i, commandsRunning] of checks.entries()) {
      const runtime = { ...ctx.runtime, commandsRunning } as typeof ctx.runtime
      const { tasks } = (await dispatch("task.archivePreflight", { taskIds: ["g"] }, { ...claude, runtime })) as {
        tasks: { blocked?: string }[]
      }
      expect(tasks[0]?.blocked).toBe(["background", "unknown"][i])
      await expect(dispatch("task.archive", { taskId: "g", archived: true }, { ...claude, runtime })).rejects.toThrow(
        /^TASK_BUSY: .*\bg\b/,
      )
    }
    expect(calls).toEqual([])
    const unsure = { ...ctx.runtime, commandsRunning: async () => "unknown" as const } as typeof ctx.runtime
    await expect(
      dispatch("task.archivePreflight", { taskIds: ["g"] }, { ...claude, runtime: unsure }),
    ).resolves.toEqual({ tasks: [{ taskId: "g", live: 1, backgroundUnknown: true, lost: true }] })
    await expect(dispatch("task.archivePreflight", { taskIds: [] }, ctx)).rejects.toThrow("list of task ids")
  })
})

describe("undoing an archive on a real worktree", () => {
  it("brings back exactly the sessions it hid, with uncommitted work untouched", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "rove-archive-undo-")))
    try {
      const repo = join(root, "repo")
      mkdirSync(repo)
      const env = {
        ...process.env,
        GIT_AUTHOR_NAME: "t",
        GIT_AUTHOR_EMAIL: "t@t",
        GIT_COMMITTER_NAME: "t",
        GIT_COMMITTER_EMAIL: "t@t",
      }
      execSync("git init -q -b main && echo one > a.txt && git add . && git commit -q -m init", { cwd: repo, env })
      const store = new TaskIndexStore({ homeDir: join(root, "home") })
      await store.load()
      const orch = new Orchestrator({ store, worktrees: new GitWorktreeManager() })
      const parent = await orch.createTask({ repo, title: "parent" })
      const child = await orch.createTask({ repo, title: "child", parentTaskId: parent.id })
      const earlier = await orch.createTask({ repo, title: "earlier", parentTaskId: parent.id })
      await orch.setArchived(earlier.id, true)
      const parentDir = await orch.ensureWorktree(parent.id)
      const childDir = await orch.ensureWorktree(child.id)
      writeFileSync(join(parentDir, "a.txt"), "edited\n")
      writeFileSync(join(childDir, "new.txt"), "untracked\n")

      const base = archiveCtx().ctx
      const ctx = { ...base, orch }
      const { changed } = (await dispatch("task.archive", { taskId: parent.id, archived: true }, ctx)) as {
        changed: string[]
      }
      expect(changed.toSorted()).toEqual([parent.id, child.id].toSorted())
      await dispatch("task.archive", { taskId: parent.id, archived: false, only: changed }, ctx)

      const hidden = orch.listTasks().filter((task) => task.archived)
      expect(hidden.map((task) => task.id)).toEqual([earlier.id])
      expect(readFileSync(join(parentDir, "a.txt"), "utf8")).toBe("edited\n")
      expect(readFileSync(join(childDir, "new.txt"), "utf8")).toBe("untracked\n")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
