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

describe("add --effort", () => {
  it("rides on task.create as `effort`, so the first session carries it", async () => {
    const client = createClient()
    await invokeVerb("add", ["--repo", "/repo/x", "--command", "codex", "--effort", "xhigh", "--start"], {
      client,
      runtime: stubRuntime({ openTab: openedTab }),
    })
    expect(client.requests[0]?.name).toBe("task.create")
    expect(client.requests[0]?.payload).toMatchObject({ command: "codex", vendor: "codex", effort: "xhigh" })
    expect(client.requests[0]?.payload).not.toHaveProperty("modelEffort")
  })

  it("refuses a level the engine does not declare, before creating anything", async () => {
    const client = createClient()
    await expectApiError(
      () =>
        invokeVerb("add", ["--repo", "/repo/x", "--command", "codex", "--effort", "bogus", "--start"], {
          client,
          runtime: stubRuntime({ openTab: openedTab }),
        }),
      "BAD_EFFORT",
      /declares low, medium, high, xhigh, max, ultra, persistent$/,
    )
    expect(client.requests).toEqual([])
  })

  it("applies the level to every sibling of a --count round", async () => {
    const client = createClient()
    const runtime: ApiRuntime = { ...stubRuntime(), deliverPrompt: recordingDelivery().deliver }
    await invokeVerb(
      "add",
      ["--repo", "/repo/x", "--command", "codex", "--effort", "high", "--count", "2", "--prompt", "go"],
      { client, runtime },
    )
    const creates = client.requests.filter((r) => r.name === "task.create")
    expect(creates).toHaveLength(2)
    expect(creates.map((create) => (create.payload as { effort?: string }).effort)).toEqual(["high", "high"])
  })

  it("refuses a level no engine in an --agents plan declares", async () => {
    const client = createClient()
    const runtime: ApiRuntime = { ...stubRuntime(), deliverPrompt: recordingDelivery().deliver }
    await expectApiError(
      () =>
        invokeVerb(
          "add",
          ["--repo", "/repo/x", "--agents", "codex:1,gemini:1", "--effort", "xhigh", "--prompt", "go"],
          { client, runtime },
        ),
      "BAD_EFFORT",
      /engine gemini declares no reasoning effort levels/,
    )
    expect(client.requests).toEqual([])
  })
})
