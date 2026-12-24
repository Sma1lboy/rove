import { tmpdir } from "node:os"
import { type PromptTarget, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { homeDir } from "@sma1lboy/rove-core/env.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  FakeClient,
  expectApiError,
  openedTab,
  recordingDelivery,
  stubRuntime,
  taskFixture,
} from "./api-handler-fixtures.ts"

const savedEnv = { taskId: process.env.ROVE_TASK_ID, tabId: process.env.ROVE_TAB_ID }
beforeEach(() => {
  // biome-ignore lint/performance/noDelete: env must fully unset (assigning undefined leaves the string "undefined").
  delete process.env.ROVE_TASK_ID
  // biome-ignore lint/performance/noDelete: env must fully unset (assigning undefined leaves the string "undefined").
  delete process.env.ROVE_TAB_ID
})
afterEach(() => {
  for (const [name, value] of [
    ["ROVE_TASK_ID", savedEnv.taskId],
    ["ROVE_TAB_ID", savedEnv.tabId],
  ] as const) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
})

describe("add handler", () => {
  it("creates without stealing focus", async () => {
    const task = taskFixture()
    const client = new FakeClient({ "task.create": () => ({ taskId: "t1", task }) })
    const result = await invokeVerb("add", ["--repo", "/repo/x", "--start"], {
      client,
      runtime: stubRuntime({ openTab: openedTab }),
    })
    expect(client.requestNames).toEqual(["task.create"])
    expect(client.requests[0].payload).toEqual({ repo: "/repo/x" })
    expect(result).toEqual({
      taskId: "t1",
      task,
      engine: { vendor: "claude", command: null, model: null, effort: null },
      home: homeDir(),
      started: true,
      tabId: "tab-1",
      session: "t1::tab-1",
    })
  })

  it("refuses a --repo that is neither a repository nor a folder, before anything is created", async () => {
    const client = new FakeClient({ "task.create": () => ({ taskId: "t1", task: taskFixture() }) })
    await expectApiError(
      () =>
        invokeVerb("add", ["--repo", "/no/such/dir", "--start"], {
          client,
          runtime: stubRuntime({ openTab: openedTab, isUsableRepo: async () => false }),
        }),
      "NOT_A_REPO",
    )
    expect(client.requestNames).toEqual([])
  })

  it("a folder that is not a git repository gets a session in the folder itself, with no worktree", async () => {
    const dir = tmpdir()
    const task = taskFixture({ kind: "dir", repo: dir, worktreePath: dir, branch: "" })
    const client = new FakeClient({ "task.openDir": () => ({ taskId: "t1", task }) })
    const runtime = stubRuntime({
      openTab: openedTab,
      isUsableRepo: async () => false,
      resolveRepoRoot: async (p) => p,
    })
    const result = await invokeVerb("add", ["--repo", dir, "--start"], { client, runtime })
    expect(client.requests).toEqual([{ name: "task.openDir", payload: { dir } }])
    expect(result).toMatchObject({ taskId: "t1", started: true, tabId: "tab-1", worktree: false })

    await expectApiError(
      () => invokeVerb("add", ["--repo", dir, "--branch", "feat/x", "--start"], { client, runtime }),
      "NOT_A_REPO",
    )
    expect(client.requestNames).toEqual(["task.openDir"])
  })

  it.each([
    ["--start", ["--start"]],
    ["--prompt", ["--prompt", "tidy up"]],
  ])("a session in a plain folder starts on the engine --command names (%s)", async (_name, how) => {
    const dir = tmpdir()
    const stored = taskFixture({ kind: "dir", repo: dir, worktreePath: dir, branch: "" })
    const client = new FakeClient({
      "task.openDir": () => ({ taskId: "t1", task: { ...stored } }),
      "task.setCommand": (payload) => {
        stored.command = (payload as { command: string }).command
        return {}
      },
      "task.setPrompt": () => ({}),
      "task.get": () => ({ task: { ...stored } }),
    })
    const { calls, deliver } = recordingDelivery()
    const opened: PromptTarget[] = []
    const runtime = stubRuntime({
      deliverPrompt: deliver,
      openTab: async (daemon, target, kind) => {
        opened.push(target)
        return openedTab(daemon, target, kind)
      },
      isUsableRepo: async () => false,
    })
    const command = "claude --model opus --add-dir /srv/shared"
    const result = await invokeVerb("add", ["--repo", dir, "--no-parent", "--command", command, ...how], {
      client,
      runtime,
    })
    expect([...opened, ...calls.map((call) => call.target)]).toMatchObject([{ id: "t1", command }])
    expect(result).toMatchObject({ engine: { command }, task: { command } })
  })

  it.each(["a b", "-rf", "feat/x..y"])(
    "refuses --branch %j git will not accept, before anything is created",
    async (bad) => {
      const client = new FakeClient({ "task.create": () => ({ taskId: "t1", task: taskFixture() }) })
      await expectApiError(
        () =>
          invokeVerb("add", ["--repo", "/repo/x", "--branch", bad, "--start"], {
            client,
            runtime: stubRuntime({ openTab: openedTab, isValidBranchName: async () => false }),
          }),
        "INVALID_BRANCH",
      )
      expect(client.requestNames).toEqual([])
    },
  )

  it("leaves a parallel round's --branch refusal to the parallel path", async () => {
    const client = new FakeClient({ "task.create": () => ({ taskId: "t1", task: taskFixture() }) })
    await expectApiError(
      () =>
        invokeVerb("add", ["--repo", "/repo/x", "--count", "3", "--prompt", "p", "--branch", "a b"], {
          client,
          runtime: stubRuntime({ isValidBranchName: async () => false }),
        }),
      "BAD_FLAG",
    )
  })

  it("says so when --repo resolved UP out of a subdirectory", async () => {
    const client = new FakeClient({ "task.create": () => ({ taskId: "t1", task: taskFixture() }) })
    const result = (await invokeVerb("add", ["--repo", "/repo/x/packages/app", "--start"], {
      client,
      runtime: stubRuntime({ openTab: openedTab, resolveRepoRoot: async () => "/repo/x" }),
    })) as { repoResolvedFrom?: string }
    expect(result.repoResolvedFrom).toBe("/repo/x/packages/app")
    expect(client.requests[0].payload).toMatchObject({ repo: "/repo/x" })
  })

  it("stays quiet when --repo already named the root, or git only realpath'd it", async () => {
    const client = new FakeClient({ "task.create": () => ({ taskId: "t1", task: taskFixture() }) })
    const exact = (await invokeVerb("add", ["--repo", "/repo/x", "--start"], {
      client,
      runtime: stubRuntime({ openTab: openedTab }),
    })) as {
      repoResolvedFrom?: string
    }
    expect(exact.repoResolvedFrom).toBeUndefined()
    const symlinked = (await invokeVerb("add", ["--repo", "/tmp/x", "--start"], {
      client,
      runtime: stubRuntime({ openTab: openedTab, resolveRepoRoot: async () => "/private/tmp/x" }),
    })) as { repoResolvedFrom?: string }
    expect(symlinked.repoResolvedFrom).toBeUndefined()
  })

  it("canonicalizes repo and uses the configured default engine", async () => {
    const client = new FakeClient({ "task.create": () => ({ taskId: "t1", task: taskFixture() }) })
    await invokeVerb("add", ["--repo", "/repo/x/worktree", "--start"], {
      client,
      runtime: stubRuntime({
        openTab: openedTab,
        resolveRepoRoot: async () => "/repo/x",
        defaultVendor: async () => "codex",
      }),
    })
    expect(client.requests[0].payload).toEqual({ repo: "/repo/x", command: "codex", vendor: "codex" })
  })

  it("applies status and pin then returns the refreshed task", async () => {
    const fresh = taskFixture({ status: "in_progress", pinned: true })
    const client = new FakeClient({
      "task.create": () => ({ taskId: "t1", task: taskFixture() }),
      "task.status": () => ({}),
      "task.pin": () => ({}),
      "task.get": () => ({ task: fresh }),
    })
    const result = (await invokeVerb(
      "add",
      ["--repo", "/repo/x", "--status", "in_progress", "--pin", "--title", "My task", "--start"],
      { client, runtime: stubRuntime({ openTab: openedTab }) },
    )) as { task: unknown }
    expect(client.requestNames).toEqual(["task.create", "task.status", "task.pin", "task.get"])
    expect(result.task).toEqual(fresh)
  })

  it("passes branch, base branch, and command to creation", async () => {
    const client = new FakeClient({ "task.create": () => ({ taskId: "t1", task: taskFixture() }) })
    await invokeVerb(
      "add",
      ["--repo", "/repo/x", "--branch", "feat/x", "--base-branch", "main", "--command", "codex", "--start"],
      {
        client,
        runtime: stubRuntime({ openTab: openedTab }),
      },
    )
    expect(client.requests[0].payload).toEqual({
      repo: "/repo/x",
      branch: "feat/x",
      baseRef: "main",
      command: "codex",
      vendor: "codex",
    })
  })

  it("records the generic protocol for a command naming no known engine", async () => {
    const client = new FakeClient({ "task.create": () => ({ taskId: "t1", task: taskFixture() }) })
    await invokeVerb("add", ["--repo", "/repo/x", "--command", "my-wrapper --go", "--start"], {
      client,
      runtime: stubRuntime({ openTab: openedTab }),
    })
    expect(client.requests[0].payload).toEqual({ repo: "/repo/x", command: "my-wrapper --go", vendor: "generic" })
  })

  it("delivers an explicit prompt to the created task and persists the brief on the record", async () => {
    const task = taskFixture({ kind: "task", vendor: "codex", modelEffort: "high" })
    const client = new FakeClient({
      "task.create": () => ({ taskId: "t1", task }),
      "task.get": () => ({ task }),
      "task.setPrompt": () => ({}),
    })
    const { calls, deliver } = recordingDelivery()
    const result = (await invokeVerb("add", ["--repo", "/repo/x", "--prompt", "do it"], {
      client,
      runtime: stubRuntime({ deliverPrompt: deliver }),
    })) as Record<string, unknown>
    expect(calls[0]).toMatchObject({
      target: { id: "t1", vendor: "codex", modelEffort: "high", newTask: true },
      prompt: "do it",
    })
    expect(result).toMatchObject({ started: true, engineReady: true, delivered: true, session: "t1::tab-1" })
    expect(client.requests).toContainEqual({ name: "task.setPrompt", payload: { taskId: "t1", prompt: "do it" } })
  })

  it("says so when the brief was delivered but never persisted", async () => {
    const task = taskFixture({ kind: "task", vendor: "claude" })
    const client = new FakeClient({
      "task.create": () => ({ taskId: "t1", task }),
      "task.get": () => ({ task }),
      "task.setPrompt": () => {
        throw new Error("issues store is read-only")
      },
    })
    const result = (await invokeVerb("add", ["--repo", "/repo/x", "--prompt", "do it"], {
      client,
      runtime: stubRuntime({ deliverPrompt: recordingDelivery().deliver }),
    })) as Record<string, unknown>
    expect(result).toMatchObject({ taskId: "t1", delivered: true, promptPersisted: false })
  })

  it("reports a created task whose prompt never landed", async () => {
    const task = taskFixture({ kind: "task", vendor: "kimi" })
    const client = new FakeClient({
      "task.create": () => ({ taskId: "t1", task }),
      "task.get": () => ({ task }),
      "task.setPrompt": () => ({}),
    })
    await expectApiError(
      () =>
        invokeVerb("add", ["--repo", "/repo/x", "--prompt", "do it"], {
          client,
          runtime: stubRuntime({ deliverPrompt: recordingDelivery({ delivered: false }).deliver }),
        }),
      "NOT_DELIVERED",
    )
    expect(client.requestNames).not.toContain("task.setPrompt")
  })

  it("keeps the spawn-task alias", async () => {
    const client = new FakeClient({ "task.create": () => ({ taskId: "t1", task: taskFixture() }) })
    const result = (await invokeVerb("spawn-task", ["--repo", "/repo/x", "--start"], {
      client,
      runtime: stubRuntime({ openTab: openedTab }),
    })) as { taskId: string }
    expect(result.taskId).toBe("t1")
  })
})
