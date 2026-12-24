import { mkdtempSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc.ts"
import { type DispatchDeps, dispatchAutomation } from "@sma1lboy/rove-daemon/daemon/automations/automation-dispatch.ts"
import { runAutomationOnce } from "@sma1lboy/rove-daemon/daemon/automations/automation-runner.ts"
import { AutomationsStore } from "@sma1lboy/rove-daemon/daemon/automations/automations-store.ts"
import { routineDir } from "@sma1lboy/rove-daemon/daemon/automations/routine-dir.ts"
import type { Automation, DaemonTask } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fakeDeliveries } from "./automation-runner-fixtures.ts"

const NOW = new Date(2026, 6, 31, 10, 0, 0).getTime()
const REPO = process.cwd()
const link = {} as DaemonRpcClient

function automation(over: Partial<Automation> = {}): Automation {
  return {
    id: "auto-1",
    name: "daily audit",
    repo: REPO,
    prompt: "what changed since yesterday?",
    schedule: "0 9 * * *",
    enabled: true,
    persistentSession: true,
    nextRunAt: new Date(NOW).toISOString(),
    missedRunGraceMinutes: 60,
    createdAt: new Date(NOW - 86_400_000).toISOString(),
    updatedAt: new Date(NOW - 86_400_000).toISOString(),
    ...over,
  }
}

function task(over: Partial<DaemonTask> = {}): DaemonTask {
  return {
    id: "task-1",
    title: "daily audit",
    repo: REPO,
    branch: "routine/daily-audit",
    worktreePath: "/wt/daily-audit",
    status: "in_progress",
    createdAt: new Date(NOW).toISOString(),
    updatedAt: new Date(NOW).toISOString(),
    ...over,
  } as DaemonTask
}

function harness(
  args: {
    tasks?: Record<string, DaemonTask>
    deliver?: DispatchDeps["runtime"]["deliverPromptToLiveEngineDetailed"]
    startOk?: boolean
    atMenu?: true
    resumed?: boolean
  } = {},
) {
  const created: unknown[] = []
  const spawned: Array<{ taskId: string; prompt: string; options?: unknown }> = []
  const delivered: Array<{ taskId: string; prompt: string }> = []
  const deps: DispatchDeps = {
    orch: {
      createTask: async (input: never) => {
        created.push(input)
        return task({ id: `task-${created.length}` })
      },
      openDirectoryTask: async (input: never) => {
        created.push(input)
        return task({ id: `task-${created.length}` })
      },
      getTask: (id: string) => args.tasks?.[id],
    },
    runtime: {
      deliverPromptToLiveEngineTabDetailed: async () => {
        throw new Error("standing must not use bound-tab delivery")
      },
      startTaskSessionWithPrompt: async (_l: DaemonRpcClient, taskId: string, prompt: string, options?: object) => {
        spawned.push({ taskId, prompt, ...(options && Object.keys(options).length > 0 ? { options } : {}) })
        if (args.atMenu) return { started: false, atMenu: args.atMenu, error: MENU }
        return { started: args.startOk !== false, ...(args.resumed ? { resumed: true } : {}) }
      },
      deliverPromptToLiveEngineDetailed:
        args.deliver ??
        (async (t: { id: string }, prompt: string) => {
          delivered.push({ taskId: t.id, prompt })
          return { outcome: "delivered" as const, tabId: "tab-1" }
        }),
    },
    link: () => link,
    now: () => NOW,
  }
  return { created, spawned, delivered, deps }
}

describe("standing session — first firing", () => {
  it("creates ONE task, marks it as the routine's, and reports its id back", async () => {
    const { created, spawned, deps } = harness()

    const outcome = await dispatchAutomation(deps, automation())

    expect(created).toHaveLength(1)
    expect(created[0]).toMatchObject({ repo: REPO, routine: { automationId: "auto-1" } })
    expect(spawned).toEqual([{ taskId: "task-1", prompt: "what changed since yesterday?" }])
    expect(outcome).toMatchObject({ status: "dispatched", taskId: "task-1", sessionTaskIdToSet: "task-1" })
  })

  it("marks a fresh-per-run routine's task as the routine's too, without making it the standing session", async () => {
    const { created, deps } = harness()

    const outcome = await dispatchAutomation(deps, automation({ persistentSession: false }))

    expect(created[0]).toMatchObject({ routine: { automationId: "auto-1" } })
    expect(outcome).not.toHaveProperty("sessionTaskIdToSet")
  })

  it("remembers the task even when its engine failed to start", async () => {
    const { deps } = harness({ startOk: false })

    const outcome = await dispatchAutomation(deps, automation())

    expect(outcome).toMatchObject({ status: "dispatch_failed", taskId: "task-1", sessionTaskIdToSet: "task-1" })
  })
})

describe("standing session — later firings", () => {
  it("delivers into the live engine instead of creating a second task", async () => {
    const { created, delivered, spawned, deps } = harness({ tasks: { "task-1": task() } })

    const outcome = await dispatchAutomation(deps, automation({ sessionTaskId: "task-1" }))

    expect(created).toHaveLength(0)
    expect(spawned).toHaveLength(0)
    expect(delivered).toEqual([{ taskId: "task-1", prompt: "what changed since yesterday?" }])
    expect(outcome).toMatchObject({ status: "dispatched", taskId: "task-1" })
    expect(outcome.sessionTaskIdToSet).toBeUndefined()
  })

  it("respawns the same worktree when the engine died, recorded as revived", async () => {
    const { created, spawned, deps } = harness({
      tasks: { "task-1": task() },
      deliver: async () => ({ outcome: "no-session" as const }),
    })

    const outcome = await dispatchAutomation(deps, automation({ sessionTaskId: "task-1" }))

    expect(created).toHaveLength(0)
    expect(spawned).toEqual([
      {
        taskId: "task-1",
        prompt: "what changed since yesterday?",
        options: { resumedPrompt: "what changed since yesterday?" },
      },
    ])
    expect(outcome).toMatchObject({ status: "revived", taskId: "task-1" })
  })

  it("a new-conversation routine revives without reopening, and says so to the runtime", async () => {
    const { spawned, deps } = harness({
      tasks: { "task-1": task() },
      deliver: async () => ({ outcome: "no-session" as const }),
    })

    const outcome = await dispatchAutomation(deps, automation({ sessionTaskId: "task-1", newConversation: true }))

    expect(spawned[0]?.options).toEqual({ newConversation: true })
    expect(outcome).toMatchObject({ status: "revived", taskId: "task-1" })
    expect(outcome.resumed).toBeUndefined()
  })

  it.each([
    ["is mid-deletion", { deletion: { at: NOW } as never }],
    ["lost its worktree", { worktreePath: "" }],
  ])("rebuilds when the standing task %s", async (_why, broken) => {
    const { created, deps } = harness({ tasks: { "task-1": task(broken) } })

    const outcome = await dispatchAutomation(deps, automation({ sessionTaskId: "task-1" }))

    expect(created).toHaveLength(1)
    expect(outcome.sessionTaskIdToSet).toBe("task-1")
  })
})

describe("runAutomationOnce persists the standing link", () => {
  it("writes sessionTaskId on the first firing so the next one reuses it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-routine-link-"))
    const store = new AutomationsStore(join(dir, "automations.json"), () => NOW)
    await store.init()
    const created = await store.create({
      name: "daily audit",
      repo: REPO,
      prompt: "what changed since yesterday?",
      schedule: "0 9 * * *",
      missedRunGraceMinutes: 60,
      persistentSession: true,
    })
    const { deps } = harness()

    const status = await runAutomationOnce(
      { store, deliveries: fakeDeliveries().store, orch: deps.orch, runtime: deps.runtime, link, now: () => NOW },
      created,
      { scheduledFor: NOW, trigger: "scheduled" },
    )

    expect(status).toBe("dispatched")
    expect(store.get(created.id)?.sessionTaskId).toBe("task-1")
    expect(store.runsFor(created.id)[0]).toMatchObject({ status: "dispatched", taskId: "task-1" })
  })

  it("clears a stale link so a deleted task cannot wedge the routine forever", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-routine-stale-"))
    const store = new AutomationsStore(join(dir, "automations.json"), () => NOW)
    await store.init()
    const created = await store.create({
      name: "daily audit",
      repo: REPO,
      prompt: "p",
      schedule: "0 9 * * *",
      missedRunGraceMinutes: 60,
      persistentSession: true,
    })
    await store.update(created.id, { sessionTaskId: "deleted-task" })
    const { deps } = harness({ tasks: {} })

    await runAutomationOnce(
      { store, deliveries: fakeDeliveries().store, orch: deps.orch, runtime: deps.runtime, link, now: () => NOW },
      store.get(created.id) as Automation,
      {
        scheduledFor: NOW,
        trigger: "scheduled",
      },
    )

    expect(store.get(created.id)?.sessionTaskId).toBe("task-1")
  })
})

describe("projectless routine firing", () => {
  const home = mkdtempSync(join(tmpdir(), "rove-routine-home-"))
  beforeEach(() => vi.stubEnv("ROVE_HOME_DIR", home))
  afterEach(() => vi.unstubAllEnvs())

  it("opens a noProject directory task in the routine's own dir, linked to the routine either way", async () => {
    const standing = harness()
    await dispatchAutomation(standing.deps, automation({ repo: undefined, model: "m1", vendor: "codex" }))
    expect(standing.created[0]).toMatchObject({
      dir: routineDir("auto-1"),
      noProject: true,
      title: "daily audit",
      vendor: "codex",
      model: "m1",
      routine: { automationId: "auto-1" },
    })
    expect(statSync(routineDir("auto-1")).isDirectory()).toBe(true)

    const fresh = harness()
    await dispatchAutomation(fresh.deps, automation({ repo: undefined, persistentSession: false }))
    expect(fresh.created[0]).toMatchObject({
      dir: routineDir("auto-1"),
      noProject: true,
      routine: { automationId: "auto-1" },
    })
  })

  it("revives a dead standing session in the same directory", async () => {
    const dir = routineDir("auto-1")
    const { deps, spawned } = harness({
      tasks: { "task-1": task({ worktreePath: dir }) },
      deliver: async () => ({ outcome: "no-engine" as const, tabId: "tab-1" }),
    })
    const outcome = await dispatchAutomation(deps, automation({ repo: undefined, sessionTaskId: "task-1" }))
    expect(outcome.status).toBe("revived")
    expect(spawned).toHaveLength(1)
  })
})

const MENU = 'not sent: tab-1 is showing a menu with "Update now" highlighted'

it("a standing session at a menu the engine never reported needs attention, names the option and keeps its session", async () => {
  const { created, spawned, deps } = harness({
    tasks: { "task-1": task() },
    deliver: async () => ({ outcome: "awaiting-permission", error: MENU }),
  })
  const outcome = await dispatchAutomation(deps, automation({ sessionTaskId: "task-1" }))
  expect(outcome).toMatchObject({ status: "dispatch_failed", taskId: "task-1", error: MENU })
  expect(outcome.blocked).toEqual({ run: false, reason: "awaiting-permission" })
  expect([created, spawned]).toEqual([[], []])
})

it("a question the engine did report is still a quiet skip", async () => {
  const { deps } = harness({
    tasks: { "task-1": task() },
    deliver: async () => ({ outcome: "awaiting-permission" }),
  })
  expect(await dispatchAutomation(deps, automation({ sessionTaskId: "task-1" }))).toMatchObject({
    status: "skipped_blocked",
    error: "awaiting-permission",
  })
})

it("a run whose new engine opens at a menu needs attention and names the option", async () => {
  const { deps } = harness({ atMenu: true })
  expect(await dispatchAutomation(deps, automation())).toMatchObject({ status: "dispatch_failed", error: MENU })
})
