import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type ApiRuntime, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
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

function createClient(): FakeClient {
  return new FakeClient({ "task.create": () => ({ taskId: "t1", task: taskFixture() }) })
}

describe("add --model", () => {
  it("rides on task.create as `model` — wire key and record field agree", async () => {
    const client = createClient()
    await invokeVerb("add", ["--repo", "/repo/x", "--command", "pi", "--model", "cliproxy/claude-fable-5", "--start"], {
      client,
      runtime: stubRuntime({ openTab: openedTab }),
    })
    expect(client.requests[0]?.name).toBe("task.create")
    expect(client.requests[0]?.payload).toMatchObject({ command: "pi", vendor: "pi", model: "cliproxy/claude-fable-5" })
  })

  it("refuses an engine that declares no model flag, before creating anything", async () => {
    const client = createClient()
    await expectApiError(
      () =>
        invokeVerb("add", ["--repo", "/repo/x", "--command", "copilot", "--model", "gpt-5", "--start"], {
          client,
          runtime: stubRuntime({ openTab: openedTab }),
        }),
      "BAD_MODEL",
      /engine copilot declares no model flag/,
    )
    expect(client.requests).toEqual([])
  })

  it("refuses --model without --command or --agents so a pin never launches on the repo default", async () => {
    const client = createClient()
    const runtime = stubRuntime({ openTab: openedTab, defaultVendor: async () => "antigravity" })
    await expectApiError(
      () => invokeVerb("add", ["--repo", "/repo/x", "--model", "claude-opus-5-5", "--start"], { client, runtime }),
      "MISSING_FLAG",
      /requires an explicit engine.*antigravity/,
    )
    expect(client.requests).toEqual([])
  })

  it("refuses --model without --command on --count, plain folders, and --workspace-on", async () => {
    const client = createClient()
    const runtime: ApiRuntime = {
      ...stubRuntime({ openTab: openedTab, defaultVendor: async () => "antigravity" }),
      deliverPrompt: recordingDelivery().deliver,
    }
    await expectApiError(
      () =>
        invokeVerb("add", ["--repo", "/repo/x", "--count", "2", "--model", "claude-opus-5-5", "--prompt", "go"], {
          client,
          runtime,
        }),
      "MISSING_FLAG",
      /requires an explicit engine/,
    )
    const dir = mkdtempSync(join(tmpdir(), "rove-plain-model-"))
    try {
      await expectApiError(
        () =>
          invokeVerb("add", ["--repo", dir, "--model", "claude-opus-5-5", "--start"], {
            client,
            runtime: { ...runtime, isUsableRepo: async () => false },
          }),
        "MISSING_FLAG",
        /requires an explicit engine/,
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    await expectApiError(
      () =>
        invokeVerb(
          "add",
          ["--workspace-on", "mac", "--repo", "/repo/x", "--model", "claude-opus-5-5", "--prompt", "go"],
          { client, runtime },
        ),
      "MISSING_FLAG",
      /requires an explicit engine/,
    )
    expect(client.requests).toEqual([])
  })

  it("allows --model with --agents and warns on any mismatched engine in the plan", async () => {
    const client = new FakeClient({
      "task.create": (payload) => ({ taskId: "t1", task: taskFixture(payload as Record<string, unknown>) }),
      "task.setPrompt": () => ({}),
    })
    const runtime: ApiRuntime = { ...stubRuntime(), deliverPrompt: recordingDelivery().deliver }
    const result = await invokeVerb(
      "add",
      ["--repo", "/repo/x", "--agents", "claude:1,codex:1", "--model", "gpt-5.5", "--prompt", "go"],
      { client, runtime },
    )
    expect(result).toMatchObject({
      warnings: [expect.stringContaining("engine claude is unlikely to run model")],
    })
  })

  it("warns on a foreign model in a plain folder when --command is explicit", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-plain-warn-"))
    const client = new FakeClient({
      "task.openDir": (payload) => ({
        task: taskFixture({ ...(payload as Record<string, unknown>), kind: "dir", worktreePath: dir }),
      }),
      "task.setCommand": () => ({}),
    })
    try {
      const result = await invokeVerb(
        "add",
        ["--repo", dir, "--command", "codex", "--model", "claude-opus-5-5", "--start"],
        { client, runtime: stubRuntime({ openTab: openedTab, isUsableRepo: async () => false }) },
      )
      expect(result).toMatchObject({
        warnings: [expect.stringContaining("engine codex is unlikely to run model")],
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("refuses a model when any engine in an --agents plan cannot carry it", async () => {
    const client = createClient()
    const runtime: ApiRuntime = { ...stubRuntime(), deliverPrompt: recordingDelivery().deliver }
    await expectApiError(
      () =>
        invokeVerb(
          "add",
          ["--repo", "/repo/x", "--agents", "claude:1,copilot:1", "--model", "opus", "--prompt", "go"],
          { client, runtime },
        ),
      "BAD_MODEL",
      /engine copilot/,
    )
    expect(client.requests).toEqual([])
  })
})

describe("update --model", () => {
  const taskOf = (task: Record<string, unknown>) => ({ "task.get": () => ({ task: { id: "t1", ...task } }) })

  it("sends the model on task.setVendor, verbatim", async () => {
    const client = new FakeClient({ ...taskOf({ vendor: "claude" }), "task.setVendor": () => ({}) })
    const out = await invokeVerb("update", ["--task-id", "t1", "--model", "sonnet"], {
      client,
      runtime: stubRuntime(),
    })
    expect(out).toEqual({ ok: true, taskId: "t1", updated: ["model"], engine: "claude" })
    expect(client.requests.at(-1)).toEqual({
      name: "task.setVendor",
      payload: { taskId: "t1", vendor: "claude", model: "sonnet" },
    })
  })

  it("resolves the engine from a PINNED command and refuses one without a model flag", async () => {
    const client = new FakeClient({
      ...taskOf({ vendor: "generic", command: "copilot --banner" }),
      "task.setVendor": () => ({}),
    })
    await expectApiError(
      () => invokeVerb("update", ["--task-id", "t1", "--model", "gpt-5"], { client, runtime: stubRuntime() }),
      "BAD_MODEL",
      /engine copilot/,
    )
    expect(client.requests.map((r) => r.name)).toEqual(["task.get"])
  })
})
