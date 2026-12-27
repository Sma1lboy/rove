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

const refusedRetry = (err: unknown): readonly string[] =>
  (err as { data: { nextCommandArgs: readonly string[] } }).data.nextCommandArgs

describe("a model with no engine named (#4319)", () => {
  const codexDefault = () => stubRuntime({ openTab: openedTab, defaultVendor: async () => "codex" })

  it.each([
    ["one session", ["--repo", "/repo/x", "--prompt", "fix `it`"]],
    ["parallel attempts", ["--repo", "/repo/x", "--count", "2", "--prompt", "fix it"]],
  ])("refuses another engine's model for %s and hands back a call that runs", async (_name, args) => {
    const client = createClient()
    const refused = await invokeVerb("add", [...args, "--model", "opus"], { client, runtime: codexDefault() }).catch(
      (err) => err,
    )
    expect(refused).toMatchObject({ code: "BAD_MODEL", data: { engine: "codex" } })
    expect(client.requests).toEqual([])

    const [api, verb, ...retry] = refusedRetry(refused)
    expect([api, verb]).toEqual(["api", "add"])
    const again = createClient()
    const runtime = { ...codexDefault(), deliverPrompt: recordingDelivery().deliver }
    await invokeVerb("add", retry, { client: again, runtime }).catch(() => undefined)
    expect(again.requests.find((r) => r.name === "task.create")?.payload).toMatchObject({
      command: "claude",
      vendor: "claude",
      model: "opus",
    })
  })

  it("names codex when the built-in default is claude", async () => {
    const client = createClient()
    const refused = await invokeVerb("add", ["--repo", "/repo/x", "--start", "--model", "gpt-5.5"], {
      client,
      runtime: stubRuntime({ openTab: openedTab }),
    }).catch((err) => err)
    expect(refusedRetry(refused)).toContain("--command=codex")
    expect(client.requests).toEqual([])
  })

  it.each([
    ["the default engine's own model", ["--model", "gpt-5.5"]],
    ["a model Rove cannot place", ["--model", "my-gateway-model"]],
    ["another vendor's model on an engine the caller named", ["--command", "codex", "--model", "opus"]],
  ])("starts %s", async (_name, args) => {
    const client = createClient()
    await invokeVerb("add", ["--repo", "/repo/x", "--start", ...args], { client, runtime: codexDefault() })
    expect(client.requests[0]?.payload).toMatchObject({ command: "codex", model: args.at(-1) })
  })
})
