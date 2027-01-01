import { ApiError, type ApiRuntime, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { FakeClient, expectApiError, recordingDelivery, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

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

describe("add --count (parallel round)", () => {
  it("refuses --count without a prompt (a parallel round IS its prompt)", async () => {
    const client = new FakeClient({ "task.create": () => ({ taskId: "t1", task: taskFixture() }) })
    await expectApiError(
      () => invokeVerb("add", ["--repo", "/repo/x", "--count", "3"], { client, runtime: stubRuntime() }),
      "MISSING_FLAG",
    )
    expect(client.requests).toEqual([])
  })

  it.each([
    ["--count", ["--count", "2"]],
    ["--command", ["--command", "codex"]],
  ])("refuses %s alongside --agents instead of silently ignoring it", async (_label, extra) => {
    const client = new FakeClient({ "task.create": () => ({ taskId: "t1", task: taskFixture() }) })
    await expectApiError(
      () =>
        invokeVerb("add", ["--repo", "/repo/x", "--prompt", "go", "--agents", "claude:2", ...extra], {
          client,
          runtime: stubRuntime(),
        }),
      "BAD_FLAG",
    )
    expect(client.requests).toEqual([])
  })

  const fanClient = () =>
    new FakeClient({
      "task.create": (_payload, index) => ({ taskId: `t${index + 1}`, task: taskFixture({ id: `t${index + 1}` }) }),
    })

  it("creates and delivers the requested count", async () => {
    const client = fanClient()
    const { calls, deliver } = recordingDelivery()
    const result = (await invokeVerb("add", ["--repo", "/repo/x", "--prompt", "go", "--count", "3"], {
      client,
      runtime: stubRuntime({ deliverPrompt: deliver }),
    })) as { count: number; tasks: Array<{ taskId: string }> }
    expect(result.count).toBe(3)
    expect(result.tasks.map((task) => task.taskId)).toEqual(["t1", "t2", "t3"])
    expect(calls.map((call) => call.prompt)).toEqual(["go", "go", "go"])
    expect(calls.every((call) => call.target.newTask === true)).toBe(true)
  })

  it("names each sibling the way the sidebar does — title and branch, which it gets with its worktree", async () => {
    const client = new FakeClient({
      "task.create": (_payload, index) => ({
        taskId: `t${index + 1}`,
        task: taskFixture({ id: `t${index + 1}`, branch: "" }),
      }),
      "task.list": () => ({ tasks: ["t1", "t2"].map((id) => taskFixture({ id, branch: `rove/${id}` })) }),
    })
    const result = (await invokeVerb("add", ["--repo", "/repo/x", "--prompt", "go", "--count", "2"], {
      client,
      runtime: stubRuntime({ deliverPrompt: recordingDelivery().deliver }),
    })) as { tasks: Array<Record<string, unknown>> }
    expect(result.tasks.map((t) => [t.title, t.branch])).toEqual([
      ["T", "rove/t1"],
      ["T", "rove/t2"],
    ])
    expect(Object.keys(result.tasks[0]).slice(0, 4)).toEqual(["ok", "taskId", "title", "branch"])
  })

  it("applies --status and --pin to every sibling, not just a single add", async () => {
    const client = new FakeClient({
      "task.create": (_payload, index) => ({ taskId: `t${index + 1}`, task: taskFixture({ id: `t${index + 1}` }) }),
      "task.status": () => ({}),
      "task.pin": () => ({}),
    })
    const { deliver } = recordingDelivery()
    await invokeVerb("add", ["--repo", "/repo/x", "--prompt", "go", "--count", "2", "--status", "in_review", "--pin"], {
      client,
      runtime: stubRuntime({ deliverPrompt: deliver }),
    })
    const followUps = client.requests.filter((r) => r.name === "task.status" || r.name === "task.pin")
    expect(followUps).toEqual([
      { name: "task.status", payload: { taskId: "t1", status: "in_review" } },
      { name: "task.pin", payload: { taskId: "t1", pinned: true } },
      { name: "task.status", payload: { taskId: "t2", status: "in_review" } },
      { name: "task.pin", payload: { taskId: "t2", pinned: true } },
    ])
  })

  it("expands per-vendor agent counts in order", async () => {
    const { calls, deliver } = recordingDelivery()
    await invokeVerb("add", ["--repo", "/repo/x", "--prompt", "go", "--agents", "claude:2,codex:1"], {
      client: fanClient(),
      runtime: stubRuntime({ deliverPrompt: deliver }),
    })
    expect(calls.map((call) => call.target.vendor)).toEqual(["claude", "claude", "codex"])
  })

  it("rejects a plan above the cap before creation", async () => {
    const client = fanClient()
    await expectApiError(
      () =>
        invokeVerb("add", ["--repo", "/repo/x", "--prompt", "go", "--count", "11"], {
          client,
          runtime: stubRuntime(),
        }),
      "BAD_FLAG",
    )
    expect(client.requests).toEqual([])
  })

  it("takes the ids its caller picked, one each, and the first names the group; a wrong count makes nothing", async () => {
    const client = fanClient()
    const add = (count: string) =>
      invokeVerb("add", ["--repo", "/repo/x", "--prompt", "go", "--id", "A,B", "--count", count], {
        client,
        runtime: stubRuntime({ deliverPrompt: recordingDelivery().deliver }),
      })
    await expectApiError(() => add("3"), "BAD_FLAG")
    expect(client.requests.filter((r) => r.name === "task.create")).toEqual([])
    await add("2")
    expect(client.requests.filter((r) => r.name === "task.create").map((r) => r.payload)).toMatchObject([
      { id: "A", groupId: "A" },
      { id: "B", groupId: "A" },
    ])
  })

  it("stamps a shared groupId and #i/N titles on every sibling", async () => {
    const client = fanClient()
    const { deliver } = recordingDelivery()
    const result = (await invokeVerb(
      "add",
      ["--repo", "/repo/x", "--prompt", "go", "--count", "2", "--title", "auth attempt"],
      { client, runtime: stubRuntime({ deliverPrompt: deliver }) },
    )) as { groupId: string }
    const creates = client.requests.filter((r) => r.name === "task.create").map((r) => r.payload) as Array<
      Record<string, string>
    >
    expect(creates).toHaveLength(2)
    expect(creates[0].groupId).toBe(creates[1].groupId)
    expect(creates[0].groupId).toBe(result.groupId)
    expect(creates.map((p) => p.title)).toEqual(["auth attempt #1/2", "auth attempt #2/2"])
  })

  it("leaves a single-task title un-suffixed and titleless siblings placeholder", async () => {
    const client = fanClient()
    const { deliver } = recordingDelivery()
    await invokeVerb("add", ["--repo", "/repo/x", "--prompt", "go", "--count", "1", "--title", "solo"], {
      client,
      runtime: stubRuntime({ deliverPrompt: deliver }),
    })
    await invokeVerb("add", ["--repo", "/repo/x", "--prompt", "go", "--count", "2"], {
      client,
      runtime: stubRuntime({ deliverPrompt: deliver }),
    })
    const creates = client.requests.filter((r) => r.name === "task.create").map((r) => r.payload) as Array<
      Record<string, string | undefined>
    >
    expect(creates[0].title).toBe("solo")
    expect(creates[1].title).toBe("go #1/2")
    expect(creates[2].title).toBe("go #2/2")
  })

  it("carries already-created taskIds when a mid-loop create fails (no orphans)", async () => {
    const client = new FakeClient({
      "task.create": (_payload, index) => {
        if (index === 2) throw new ApiError("store exploded", "RPC_ERROR")
        return { taskId: `t${index + 1}`, task: taskFixture({ id: `t${index + 1}` }) }
      },
    })
    const { calls, deliver } = recordingDelivery()
    try {
      await invokeVerb("add", ["--repo", "/repo/x", "--prompt", "go", "--count", "3"], {
        client,
        runtime: stubRuntime({ deliverPrompt: deliver }),
      })
      expect.unreachable("should throw")
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError)
      expect((error as ApiError).code).toBe("PARTIAL_FANOUT")
      const data = (error as ApiError).data as {
        count: number
        requested: number
        tasks: Array<{ taskId: string }>
        failures: Array<{ taskId?: string; error: { code: string } }>
      }
      expect(data.count).toBe(2)
      expect(data.requested).toBe(3)
      expect(data.tasks.map((t) => t.taskId)).toEqual(["t1", "t2"])
      expect(data.failures).toEqual([
        { ok: false, vendor: "claude", error: { message: "store exploded", code: "RPC_ERROR" } },
      ])
      expect(calls).toHaveLength(2)
    }
  })

  it("reports every id on partial delivery failure", async () => {
    const deliver: ApiRuntime["deliverPrompt"] = async (_client, target) => {
      if (target.id === "t2") throw new ApiError("boom", "SESSION_FAILED")
      return {
        session: `${target.id}::tab-1`,
        pane: `${target.id}::tab-1`,
        started: true,
        engineReady: true,
        delivered: true,
      }
    }
    try {
      await invokeVerb("add", ["--repo", "/repo/x", "--prompt", "go", "--count", "3"], {
        client: fanClient(),
        runtime: stubRuntime({ deliverPrompt: deliver }),
      })
      expect.unreachable("should throw")
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError)
      expect((error as ApiError).code).toBe("PARTIAL_FANOUT")
      expect((error as ApiError).data).toMatchObject({
        count: 3,
        tasks: [{ taskId: "t1" }, { taskId: "t3" }],
        failures: [{ taskId: "t2", error: { code: "SESSION_FAILED" } }],
      })
    }
  })
})
