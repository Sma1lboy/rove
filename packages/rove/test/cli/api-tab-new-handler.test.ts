import { ApiError, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import type { OpenedTab } from "@sma1lboy/rove-api/cli/api/tabs/tab-new.ts"
import { describe, expect, it } from "vitest"
import { FakeClient, expectApiError, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

const opened = (taskId: string): OpenedTab => ({
  tab: { kind: "engine", id: "tab-1", title: null, ordinal: 1 },
  session: `${taskId}::tab-1`,
})

const withConversation = () => ({
  state: {
    tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, spawned: true }],
    activeId: "tab-1",
    nextOrdinal: 2,
  },
  rev: 1,
})

describe("tab-new handler", () => {
  it("--kind engine on a task with a conversation spawns a shared child and starts its own tab-1", async () => {
    const child = taskFixture({
      id: "kid",
      command: "codex",
      parentTaskId: "abc",
      sharesWorkspaceOf: "abc",
      worktreePath: "/wt/abc",
    })
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ id: "abc", worktreePath: "/wt/abc" }) }),
      "tabs.get": withConversation,
      "task.spawn": () => ({ taskId: "kid", task: child, parentDirty: false, sharedLinks: [] }),
    })
    const targets: Array<{ id: string }> = []
    const result = await invokeVerb("tab-new", ["--task-id", "abc", "--kind", "engine", "--command", "codex"], {
      client,
      runtime: stubRuntime({
        openTab: async (_client, target) => {
          targets.push(target)
          return opened(target.id)
        },
      }),
    })

    expect(client.requests.find((r) => r.name === "task.spawn")?.payload).toMatchObject({
      parentTaskId: "abc",
      worktree: false,
      command: "codex",
    })
    expect(targets).toEqual([expect.objectContaining({ id: "kid", command: "codex" })])
    expect(result).toMatchObject({ ok: true, taskId: "abc", childTaskId: "kid", tabId: "tab-1", session: "kid::tab-1" })
    expect(client.requestNames).not.toContain("terminalTab.add")
  })

  it("--model and --effort go to the new conversation, checked against its engine first", async () => {
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ id: "abc", worktreePath: "/wt/abc" }) }),
      "tabs.get": withConversation,
      "task.spawn": () => ({ taskId: "kid", task: taskFixture({ id: "kid", worktreePath: "/wt/abc" }) }),
    })
    const open = (effort: string) =>
      invokeVerb(
        "tab-new",
        ["--task-id", "abc", "--kind", "engine", "--command", "codex", "--model", "gpt-6", "--effort", effort],
        { client, runtime: stubRuntime({ openTab: async (_client, target) => opened(target.id) }) },
      )
    await expectApiError(() => open("bogus"), "BAD_EFFORT")
    expect(client.requestNames).not.toContain("task.spawn")
    await open("ultra")
    expect(client.requests.find((r) => r.name === "task.spawn")?.payload).toMatchObject({
      command: "codex",
      model: "gpt-6",
      effort: "ultra",
    })
  })

  it("--kind engine on a task with no conversation starts the task's own tab-1 and spawns no child", async () => {
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ id: "abc", worktreePath: "/wt/abc" }) }),
      "tabs.get": () => ({ state: null, rev: 0 }),
      "terminalTab.add": () => ({ clients: 1 }),
    })
    const targets: string[] = []
    const result = await invokeVerb("tab-new", ["--task-id", "abc", "--kind", "engine"], {
      client,
      runtime: stubRuntime({
        openTab: async (_client, target) => {
          targets.push(target.id)
          return opened(target.id)
        },
      }),
    })

    expect(targets).toEqual(["abc"])
    expect(client.requestNames).not.toContain("task.spawn")
    expect(result).toMatchObject({ ok: true, taskId: "abc", tabId: "tab-1", session: "abc::tab-1", clients: 1 })
    expect(result).not.toHaveProperty("childTaskId")
  })

  it("--kind engine on a task that only opened a shell (unstarted tab-1 beside it) still starts its own tab-1", async () => {
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ id: "abc", worktreePath: "/wt/abc" }) }),
      "tabs.get": () => ({
        state: {
          tabs: [
            { kind: "engine", id: "tab-1", title: null, ordinal: 1 },
            { kind: "command", id: "tab-2", title: null, ordinal: 2, command: ["sh"] },
          ],
          activeId: "tab-2",
          nextOrdinal: 3,
        },
        rev: 2,
      }),
      "terminalTab.add": () => ({ clients: 0 }),
    })
    const result = await invokeVerb("tab-new", ["--task-id", "abc", "--kind", "engine"], {
      client,
      runtime: stubRuntime({ openTab: async (_client, target) => opened(target.id) }),
    })
    expect(client.requestNames).not.toContain("task.spawn")
    expect(result).not.toHaveProperty("childTaskId")
  })

  it("--kind engine on a task whose unspawned tab-1 holds a live session counts as started: a shared child", async () => {
    const child = taskFixture({ id: "kid", parentTaskId: "abc", sharesWorkspaceOf: "abc", worktreePath: "/wt/abc" })
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ id: "abc", worktreePath: "/wt/abc" }) }),
      "tabs.get": () => ({
        state: { tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1 }], activeId: "tab-1", nextOrdinal: 2 },
        rev: 1,
      }),
      "task.list": () => ({ tasks: [] }),
      "task.spawn": () => ({ taskId: "kid", task: child, parentDirty: false, sharedLinks: [] }),
    })
    const result = await invokeVerb("tab-new", ["--task-id", "abc", "--kind", "engine"], {
      client,
      runtime: stubRuntime({
        taskTabs: async () => ({ tabs: [{ id: "tab-1", kind: "engine", alive: true }] as never, running: true }),
        openTab: async (_client, target) => opened(target.id),
      }),
    })
    expect(result).toMatchObject({ childTaskId: "kid" })
  })

  it("--kind engine --command on a task with no conversation re-points the task's engine first", async () => {
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ id: "abc", worktreePath: "/wt/abc" }) }),
      "tabs.get": () => ({ state: null, rev: 0 }),
      "task.setCommand": () => ({}),
      "terminalTab.add": () => ({ clients: 0 }),
    })
    await invokeVerb("tab-new", ["--task-id", "abc", "--kind", "engine", "--command", "codex"], {
      client,
      runtime: stubRuntime({ openTab: async (_client, target) => opened(target.id) }),
    })

    expect(client.requests.find((r) => r.name === "task.setCommand")?.payload).toMatchObject({
      taskId: "abc",
      command: "codex",
    })
    expect(client.requestNames).not.toContain("task.spawn")
  })

  it("--kind engine refused by the engine cap takes the empty child back", async () => {
    const child = taskFixture({ id: "kid", parentTaskId: "abc", sharesWorkspaceOf: "abc", worktreePath: "/wt/abc" })
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ id: "abc", worktreePath: "/wt/abc" }) }),
      "tabs.get": withConversation,
      "task.spawn": () => ({ taskId: "kid", task: child, parentDirty: false, sharedLinks: [] }),
      "task.delete": () => ({ queued: true }),
    })
    await expectApiError(
      () =>
        invokeVerb("tab-new", ["--task-id", "abc", "--kind", "engine"], {
          client,
          runtime: stubRuntime({
            openTab: async () => {
              throw new ApiError("engine cap reached", "ENGINE_LIMIT")
            },
          }),
        }),
      "ENGINE_LIMIT",
    )

    expect(client.requests.find((r) => r.name === "task.delete")?.payload).toEqual({ taskId: "kid" })
  })

  it("--kind shell opens a shared child task whose own tab-1 is the shell", async () => {
    const child = taskFixture({ id: "kid", parentTaskId: "abc", sharesWorkspaceOf: "abc", worktreePath: "/wt/abc" })
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ id: "abc", worktreePath: "/wt/abc" }) }),
      "task.spawn": () => ({ taskId: "kid", task: child, parentDirty: false, sharedLinks: [] }),
    })
    const calls: Array<{ id: string; kind: string; home?: boolean }> = []
    const result = await invokeVerb("tab-new", ["--task-id", "abc", "--kind", "shell"], {
      client,
      runtime: stubRuntime({
        openTab: async (_client, target, kind, opts) => {
          calls.push({ id: target.id, kind, home: opts?.home })
          return {
            tab: { kind: "command", id: "tab-1", title: null, ordinal: 1, command: ["sh"] },
            session: `${target.id}::tab-1`,
          }
        },
      }),
    })

    expect(client.requests.find((r) => r.name === "task.spawn")?.payload).toMatchObject({
      parentTaskId: "abc",
      worktree: false,
      title: "shell",
    })
    expect(calls).toEqual([{ id: "kid", kind: "shell", home: true }])
    expect(result).toMatchObject({ ok: true, taskId: "abc", childTaskId: "kid", tabId: "tab-1", session: "kid::tab-1" })
    expect(client.requestNames).not.toContain("terminalTab.add")
  })

  it("--kind shell on a fresh Ungrouped task is that task's own tab-1, no child", async () => {
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ id: "abc", kind: "dir", noProject: true }) }),
      "tabs.get": () => ({ state: null, rev: 0 }),
      "terminalTab.add": () => ({ clients: 1 }),
    })
    const calls: Array<{ id: string; home?: boolean }> = []
    const result = await invokeVerb("tab-new", ["--task-id", "abc", "--kind", "shell"], {
      client,
      runtime: stubRuntime({
        openTab: async (_client, target, _kind, opts) => {
          calls.push({ id: target.id, home: opts?.home })
          return {
            tab: { kind: "command", id: "tab-1", title: null, ordinal: 1, command: ["sh"] },
            session: "abc::tab-1",
          }
        },
      }),
    })

    expect(calls).toEqual([{ id: "abc", home: true }])
    expect(client.requestNames).not.toContain("task.spawn")
    expect(result).toMatchObject({ ok: true, taskId: "abc", tabId: "tab-1", clients: 1 })
    expect(result).not.toHaveProperty("childTaskId")
  })

  it("--kind shell on an Ungrouped task whose engine did not start leaves that engine's tab alone", async () => {
    const child = taskFixture({ id: "kid", parentTaskId: "abc", sharesWorkspaceOf: "abc" })
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ id: "abc", kind: "dir", noProject: true }) }),
      "tabs.get": () => ({ state: null, rev: 0 }),
      "task.list": () => ({ tasks: [] }),
      "task.spawn": () => ({ taskId: "kid", task: child, parentDirty: false, sharedLinks: [] }),
    })
    const opens: string[] = []
    const result = await invokeVerb("tab-new", ["--task-id", "abc", "--kind", "shell", "--type", "claude auth login"], {
      client,
      runtime: stubRuntime({
        taskTabs: async () => ({
          tabs: [{ id: "tab-1", kind: "engine", alive: true, unregistered: true }] as never,
          running: false,
        }),
        openTab: async (_client, target) => {
          opens.push(target.id)
          return opened(target.id)
        },
      }),
    })
    expect(opens).toEqual(["kid"])
    expect(result).toMatchObject({ childTaskId: "kid" })
  })

  it("--kind shell that fails to start keeps the child it created and names it", async () => {
    const child = taskFixture({ id: "kid", parentTaskId: "abc", sharesWorkspaceOf: "abc", worktreePath: "/wt/abc" })
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ id: "abc", worktreePath: "/wt/abc" }) }),
      "task.spawn": () => ({ taskId: "kid", task: child, parentDirty: false, sharedLinks: [] }),
    })
    const err = await invokeVerb("tab-new", ["--task-id", "abc", "--kind", "shell"], {
      client,
      runtime: stubRuntime({
        openTab: async () => {
          throw new ApiError("pty host unreachable", "SESSION_FAILED")
        },
      }),
    }).catch((e: unknown) => e)

    expect(err).toMatchObject({ code: "SESSION_FAILED", data: { childTaskId: "kid" } })
    expect(client.requestNames).not.toContain("task.delete")
  })
})
