import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { protocolSpec } from "@sma1lboy/rove-core/engine/engine-presets.ts"
import { screenErrorLine } from "@sma1lboy/rove-core/engine/screen-state.ts"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { FakeClient, openedTab, recordingDelivery, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

const screen = vi.hoisted(() => ({ error: undefined as string | undefined }))
vi.mock("@sma1lboy/rove-api/cli/api/engine-screen.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sma1lboy/rove-api/cli/api/engine-screen.ts")>()),
  engineScreenError: async () => screen.error,
}))

beforeEach(() => {
  screen.error = undefined
})

function daemonWith(state: string, detail?: Record<string, unknown>) {
  const task = taskFixture({ vendor: "codex", command: "codex" })
  return new FakeClient({
    "task.get": () => ({ task }),
    "debug.inspect": () => ({
      activity: { tasks: { t1: { state, at: Date.now() - 1000, ...(detail ? { detail } : {}) } }, tabs: {} },
    }),
  })
}

describe("add reports what it will launch", () => {
  it("names the resolved engine and warns when the model belongs to another vendor", async () => {
    const client = new FakeClient({
      "task.create": (payload) => ({ taskId: "t1", task: taskFixture(payload as Record<string, unknown>) }),
    })
    const result = await invokeVerb(
      "add",
      ["--repo", "/repo/x", "--command", "codex", "--model", "claude-sonnet-5-5", "--start"],
      { client, runtime: stubRuntime({ openTab: openedTab }) },
    )
    expect(result).toMatchObject({
      engine: { vendor: "codex", command: "codex", model: "claude-sonnet-5-5" },
      warnings: [expect.stringContaining("codex is unlikely to run model")],
    })
  })

  it("stays quiet for a model in the engine's own family", async () => {
    const client = new FakeClient({
      "task.create": (payload) => ({ taskId: "t1", task: taskFixture(payload as Record<string, unknown>) }),
    })
    const result = await invokeVerb(
      "add",
      ["--repo", "/repo/x", "--command", "codex", "--model", "gpt-5.5", "--start"],
      {
        client,
        runtime: stubRuntime({ openTab: openedTab }),
      },
    )
    expect(result).not.toHaveProperty("warnings")
  })

  it.each([
    ["claude", "gemini-4-neon-high"],
    ["codex", "gemini-4-neon-high"],
    ["gemini", "claude-opus-5-5"],
    ["kimi", "claude-opus-5-5"],
    ["antigravity", "gpt-5.5"],
    ["antigravity", "opus"],
  ])("warns when %s is given foreign model %s", async (command, model) => {
    const client = new FakeClient({
      "task.create": (payload) => ({ taskId: "t1", task: taskFixture(payload as Record<string, unknown>) }),
    })
    const result = await invokeVerb("add", ["--repo", "/repo/x", "--command", command, "--model", model, "--start"], {
      client,
      runtime: stubRuntime({ openTab: openedTab }),
    })
    expect(result).toMatchObject({
      warnings: [expect.stringContaining(`engine ${command} is unlikely to run model`)],
    })
  })

  it.each([
    ["antigravity", "gemini-4-neon-high"],
    ["antigravity", "claude-opus-5-5-high"],
  ])("stays quiet when %s is explicitly paired with supported model %s", async (command, model) => {
    const client = new FakeClient({
      "task.create": (payload) => ({ taskId: "t1", task: taskFixture(payload as Record<string, unknown>) }),
    })
    const result = await invokeVerb("add", ["--repo", "/repo/x", "--command", command, "--model", model, "--start"], {
      client,
      runtime: stubRuntime({ openTab: openedTab }),
    })
    expect(result).not.toHaveProperty("warnings")
  })

  it("warns on update when a foreign model is pinned to an existing task", async () => {
    const client = new FakeClient({
      "task.get": () => ({ task: taskFixture({ vendor: "claude", command: "claude" }) }),
      "task.setVendor": () => ({}),
    })
    const result = await invokeVerb("update", ["--task-id", "t1", "--model", "gpt-5.5"], {
      client,
      runtime: stubRuntime(),
    })
    expect(result).toMatchObject({
      ok: true,
      warnings: [expect.stringContaining("engine claude is unlikely to run model")],
    })
  })
})

describe("collect sees a turn that failed on screen", () => {
  it("reports error with the engine's text instead of idle", async () => {
    screen.error = "■ The 'claude-sonnet-5-5' model is not supported when using Codex with a ChatGPT account."
    const result = (await invokeVerb("collect", ["--task-ids", "t1"], {
      client: daemonWith("idle"),
      runtime: stubRuntime(),
    })) as { tasks: Array<{ activity: Record<string, unknown> }> }
    expect(result.tasks[0]?.activity).toMatchObject({
      state: "error",
      source: "screen",
      detail: { note: screen.error },
    })
  })

  it("leaves a clean idle engine idle", async () => {
    const result = (await invokeVerb("collect", ["--task-ids", "t1"], {
      client: daemonWith("idle"),
      runtime: stubRuntime(),
    })) as { tasks: Array<{ activity: Record<string, unknown> }> }
    expect(result.tasks[0]?.activity).toMatchObject({ state: "idle" })
    expect(result.tasks[0]?.activity).not.toHaveProperty("source")
  })
})

describe("send says what it pasted into", () => {
  it("flags a target that was already in error", async () => {
    const result = await invokeVerb("send", ["--task-id", "t1", "--prompt", "hi", "--plain"], {
      client: daemonWith("error", { failure: "billing", note: "credit balance too low" }),
      runtime: stubRuntime({ deliverPrompt: recordingDelivery().deliver }),
    })
    expect(result).toMatchObject({
      delivered: true,
      targetState: "error",
      targetDetail: { note: "credit balance too low" },
    })
  })

  it("adds nothing for a healthy target", async () => {
    const result = await invokeVerb("send", ["--task-id", "t1", "--prompt", "hi", "--plain"], {
      client: daemonWith("turn_complete"),
      runtime: stubRuntime({ deliverPrompt: recordingDelivery().deliver }),
    })
    expect(result).not.toHaveProperty("targetState")
  })
})

describe("codex's screen error row", () => {
  const errorLine = protocolSpec("codex").errorLine as RegExp
  const footer = ["", "› Ask Codex to do anything", "", "  ? for shortcuts            100% context left"]

  it("is found at the bottom of the screen", () => {
    const rows = ["› fix the bug", "■ unexpected status 400 Bad Request: model not supported", ...footer]
    expect(screenErrorLine(errorLine, rows)).toBe("■ unexpected status 400 Bad Request: model not supported")
  })

  it("joins the rows a long error wrapped onto", () => {
    const rows = [
      "• Working",
      '■ {"type":"error","status":400,"error":',
      '{"type":"invalid_request_error","message":"The \'claude-sonnet-5-5\' model is not',
      'supported when using Codex with a ChatGPT account."}}',
    ]
    expect(screenErrorLine(errorLine, rows)).toContain("not supported when using Codex with a ChatGPT account")
  })

  it("counts for a turn still claimed as running only when nothing was drawn after it", () => {
    const ended = ["• Working", "■ stream error: model not supported"]
    const retried = [...ended, "", "› try again", "• Working (3s • esc to interrupt)"]
    expect(screenErrorLine(errorLine, ended, { last: true })).toBe("■ stream error: model not supported")
    expect(screenErrorLine(errorLine, retried, { last: true })).toBeUndefined()
  })

  it("is ignored once a later turn has scrolled it off the bottom", () => {
    const later = Array.from({ length: 20 }, (_, i) => `• worked on step ${i}`)
    const rows = ["■ stream disconnected before completion", ...later, ...footer]
    expect(screenErrorLine(errorLine, rows)).toBeUndefined()
  })

  it("does not treat an interrupt notice as an error", () => {
    const rows = ["⚠ Conversation interrupted - tell the model what to do differently.", ...footer]
    expect(screenErrorLine(errorLine, rows)).toBeUndefined()
  })
})
