import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { ApiError } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { FakeClient, expectApiError, stubRuntime } from "./api-handler-fixtures.ts"

function withPreset(): void {
  const home = mkdtempSync(join(tmpdir(), "rove-api-effort-"))
  presetHomes.push(home)
  const dir = join(home, ".config", "rove")
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, "state.json"),
    JSON.stringify({
      customEngineIds: ["mycodex"],
      "engineCommand.mycodex": "codex",
      "engineProtocol.mycodex": "codex",
      "engineName.mycodex": "My Codex",
    }),
    "utf8",
  )
  process.env.ROVE_HOME_DIR = home
}

const presetHomes: string[] = []
let homeBeforePreset: string | undefined
beforeEach(() => {
  homeBeforePreset = process.env.ROVE_HOME_DIR
})
afterEach(() => {
  if (homeBeforePreset === undefined) {
    // biome-ignore lint/performance/noDelete: the var must be truly unset when it started unset.
    delete process.env.ROVE_HOME_DIR
  } else process.env.ROVE_HOME_DIR = homeBeforePreset
  for (const home of presetHomes.splice(0)) rmSync(home, { recursive: true, force: true })
})

describe("update --effort", () => {
  const taskOf = (task: Record<string, unknown>) => ({ "task.get": () => ({ task: { id: "t1", ...task } }) })

  it("sends the level on task.setVendor once the task's engine declares it", async () => {
    const client = new FakeClient({ ...taskOf({ vendor: "codex" }), "task.setVendor": () => ({}) })
    const out = await invokeVerb("update", ["--task-id", "t1", "--effort", "xhigh"], {
      client,
      runtime: stubRuntime(),
    })
    expect(out).toEqual({ ok: true, taskId: "t1", updated: ["effort"], engine: "codex" })
    expect(client.requests.at(-1)).toEqual({
      name: "task.setVendor",
      payload: { taskId: "t1", vendor: "codex", effort: "xhigh" },
    })
  })

  it("resolves the engine from a PINNED command, not just the recorded vendor", async () => {
    const client = new FakeClient({
      ...taskOf({ vendor: "generic", command: "codex --search" }),
      "task.setVendor": () => ({}),
    })
    await invokeVerb("update", ["--task-id", "t1", "--effort", "high"], { client, runtime: stubRuntime() })
    expect(client.requests.at(-1)).toEqual({
      name: "task.setVendor",
      payload: { taskId: "t1", vendor: "codex", effort: "high" },
    })
  })

  it("refuses a level the engine does not declare, naming the ones it does", async () => {
    const client = new FakeClient(taskOf({ vendor: "codex" }))
    await expectApiError(
      () => invokeVerb("update", ["--task-id", "t1", "--effort", "none"], { client, runtime: stubRuntime() }),
      "BAD_EFFORT",
      /declares low, medium, high, xhigh, max, ultra, persistent$/,
    )
    expect(client.requests.map((r) => r.name)).toEqual(["task.get"])
  })

  it("names every effort-capable engine in the hint, not just codex", async () => {
    const client = new FakeClient(taskOf({ vendor: "gemini" }))
    try {
      await invokeVerb("update", ["--task-id", "t1", "--effort", "high"], { client, runtime: stubRuntime() })
      expect.unreachable("should have thrown")
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError)
      const hint = String((err as ApiError).data?.hint ?? "")
      expect(hint).toContain("pi")
      expect(hint).toContain("omp")
    }
  })

  it("accepts a level on a wrapped preset that declares the engine's protocol", async () => {
    withPreset()
    const client = new FakeClient({ ...taskOf({ vendor: "mycodex" }), "task.setVendor": () => ({}) })
    const out = await invokeVerb("update", ["--task-id", "t1", "--effort", "high"], {
      client,
      runtime: stubRuntime(),
    })
    expect(out).toEqual({ ok: true, taskId: "t1", updated: ["effort"], engine: "codex" })
  })

  it("leaves a wrapped preset's own id on the task", async () => {
    withPreset()
    const client = new FakeClient({
      ...taskOf({ vendor: "mycodex", command: "codex" }),
      "task.setVendor": () => ({}),
    })
    await invokeVerb("update", ["--task-id", "t1", "--effort", "high"], { client, runtime: stubRuntime() })
    expect(client.requests.at(-1)).toEqual({
      name: "task.setVendor",
      payload: { taskId: "t1", vendor: "mycodex", effort: "high" },
    })
  })
})
