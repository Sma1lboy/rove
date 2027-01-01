import { ApiError, executeVerb, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { REMOTE_CALLER } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import { describe, expect, it } from "vitest"
import { FakeClient, expectApiError, recordingTearDown, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

describe("delete --task-ids and concurrent --wait", () => {
  it("queues deduplicated --task-ids asynchronously by default and records partial failures", async () => {
    const client = new FakeClient({
      "task.delete": (payload) => {
        const id = (payload as { taskId: string }).taskId
        if (id === "b") throw new Error("DIRTY_WORKTREE: worktree b has edits")
        return { taskId: id, queued: true }
      },
    })
    const { killed, tearDownSession } = recordingTearDown()
    const res = (await invokeVerb("delete", ["--task-ids", "a, b, a, c"], {
      client,
      runtime: stubRuntime({ tearDownSession }),
    })) as { count: number; failures: number; results: Array<{ taskId: string; status: string; code?: string }> }

    expect(res).toMatchObject({ count: 3, failures: 1 })
    expect(res.results).toEqual([
      expect.objectContaining({ taskId: "a", queued: true, status: "queued" }),
      expect.objectContaining({ taskId: "b", status: "failed", code: "DIRTY_WORKTREE" }),
      expect.objectContaining({ taskId: "c", queued: true, status: "queued" }),
    ])
    expect(killed).toEqual(["a", "c"])
  })

  it("queues every deletion before awaiting any removal when --wait is passed", async () => {
    const events: string[] = []
    const client = new FakeClient({
      "task.delete": (payload) => {
        const id = (payload as { taskId: string }).taskId
        events.push(`delete:${id}`)
        return { taskId: id, queued: true }
      },
      "task.list": () => {
        events.push("list")
        return { tasks: [] }
      },
    })
    const { tearDownSession } = recordingTearDown()
    const res = (await invokeVerb("delete", ["--task-ids", "t1,t2,t3", "--wait"], {
      client,
      runtime: stubRuntime({ tearDownSession }),
    })) as { count: number; failures: number; results: Array<{ taskId: string; status: string }> }

    expect(res).toMatchObject({ count: 3, failures: 0 })
    expect(res.results.map((r) => [r.taskId, r.status])).toEqual([
      ["t1", "removed"],
      ["t2", "removed"],
      ["t3", "removed"],
    ])
    const firstList = events.indexOf("list")
    expect(events.slice(0, firstList)).toEqual(["delete:t1", "delete:t2", "delete:t3"])
  })

  it("rejects conflicting selectors and empty --task-ids", async () => {
    const client = new FakeClient({})
    await expectApiError(
      () => invokeVerb("delete", ["--task-id", "a", "--task-ids", "b,c"], { client, runtime: stubRuntime() }),
      "BAD_FLAG",
    )
    await expectApiError(
      () => invokeVerb("delete", ["--task-ids", " , , "], { client, runtime: stubRuntime() }),
      "BAD_FLAG",
    )
  })
})

describe("archive / unarchive batch targeting", () => {
  it("archives --task-ids concurrently and records busy refusals without aborting siblings", async () => {
    const client = new FakeClient({
      "task.archive": (payload) => {
        const { taskId } = payload as { taskId: string }
        if (taskId === "busy") throw new Error("TASK_BUSY: engine still running")
        return { archived: [taskId] }
      },
    })
    const res = (await invokeVerb("archive", ["--task-ids", "t1,busy,t2"], {
      client,
      runtime: stubRuntime(),
    })) as {
      archived: boolean
      count: number
      failures: number
      results: Array<{ taskId: string; status: string; code?: string }>
    }

    expect(res).toMatchObject({ archived: true, count: 3, failures: 1 })
    expect(res.results).toEqual([
      { taskId: "t1", archived: true, ids: ["t1"], status: "archived" },
      expect.objectContaining({ taskId: "busy", status: "failed", code: "TASK_BUSY" }),
      { taskId: "t2", archived: true, ids: ["t2"], status: "archived" },
    ])
  })

  it("unarchives a fan-out --group in one call", async () => {
    const client = new FakeClient({
      "task.list": () => ({
        tasks: [
          taskFixture({ id: "a", groupId: "g1", archived: true }),
          taskFixture({ id: "b", groupId: "g1", archived: true }),
          taskFixture({ id: "other", groupId: "g2", archived: true }),
        ],
      }),
      "task.archive": (payload) => ({ archived: [(payload as { taskId: string }).taskId] }),
    })
    const res = (await invokeVerb("unarchive", ["--group", "g1"], {
      client,
      runtime: stubRuntime(),
    })) as {
      groupId: string
      archived: boolean
      count: number
      failures: number
      results: Array<{ taskId: string; status: string }>
    }

    expect(res).toMatchObject({ groupId: "g1", archived: false, count: 2, failures: 0 })
    expect(res.results.map((r) => [r.taskId, r.status])).toEqual([
      ["a", "unarchived"],
      ["b", "unarchived"],
    ])
  })

  it("rejects missing or conflicting selectors on archive", async () => {
    const client = new FakeClient({})
    await expectApiError(() => invokeVerb("archive", [], { client, runtime: stubRuntime() }), "MISSING_TARGET")
    await expectApiError(
      () => invokeVerb("archive", ["--task-id", "a", "--group", "g1"], { client, runtime: stubRuntime() }),
      "BAD_FLAG",
    )
  })
})

describe("update --task-ids", () => {
  it("applies shared fields across --task-ids and captures per-task errors", async () => {
    const client = new FakeClient({
      "task.status": (payload) => {
        const { taskId } = payload as { taskId: string }
        if (taskId === "missing") throw new Error("task not found: missing")
        return {}
      },
      "task.pin": () => ({}),
    })
    const res = (await invokeVerb("update", ["--task-ids", "t1,missing,t2", "--pinned", "true", "--status", "done"], {
      client,
      runtime: stubRuntime(),
    })) as {
      ok: boolean
      count: number
      failures: number
      results: Array<{ taskId: string; status: string; code?: string }>
    }

    expect(res).toMatchObject({ ok: false, count: 3, failures: 1 })
    expect(res.results[0]).toMatchObject({ taskId: "t1", status: "updated", updated: ["pinned", "status"] })
    expect(res.results[1]).toMatchObject({ taskId: "missing", status: "failed" })
    expect(res.results[2]).toMatchObject({ taskId: "t2", status: "updated", updated: ["pinned", "status"] })
  })

  it("refuses --tab and --branch with --task-ids", async () => {
    const client = new FakeClient({})
    await expectApiError(
      () =>
        invokeVerb("update", ["--task-ids", "a,b", "--tab", "tab-1", "--title", "x"], {
          client,
          runtime: stubRuntime(),
        }),
      "BAD_FLAG",
    )
    await expectApiError(
      () => invokeVerb("update", ["--task-ids", "a,b", "--branch", "fix/one"], { client, runtime: stubRuntime() }),
      "BAD_FLAG",
    )
  })
})

describe("interrupt --task-ids", () => {
  it("reports missing ids as failed and idle ids as skipped", async () => {
    const client = new FakeClient({
      "task.list": () => ({ tasks: [taskFixture({ id: "t1" })] }),
      "debug.inspect": () => ({ activity: { tasks: { t1: { state: "idle", at: 1 } }, tabs: {} } }),
    })
    const res = (await invokeVerb("interrupt", ["--task-ids", "t1,gone"], {
      client,
      runtime: stubRuntime(),
    })) as {
      count: number
      interrupted: number
      failures: number
      results: Array<{ taskId: string; status: string; code?: string }>
    }

    expect(res).toMatchObject({ count: 2, interrupted: 0, failures: 1 })
    expect(res.results).toEqual([
      { taskId: "t1", status: "skipped", state: "idle" },
      expect.objectContaining({ taskId: "gone", status: "failed", code: "TASK_NOT_FOUND" }),
    ])
  })
})

describe("rove api batch", () => {
  it("runs JSON array ops concurrently by default over one daemon client", async () => {
    const firstEntered = deferred<void>()
    const releaseFirst = deferred<void>()
    let overlap = false
    let inFlight = 0
    const client = new FakeClient({
      "task.pin": async (payload) => {
        const { taskId } = payload as { taskId: string }
        inFlight++
        if (inFlight > 1) overlap = true
        if (taskId === "t1") {
          firstEntered.resolve()
          await releaseFirst.promise
        } else {
          await firstEntered.promise
          releaseFirst.resolve()
        }
        inFlight--
        return {}
      },
    })
    const ops = JSON.stringify([
      { id: "first", verb: "update", params: { "task-id": "t1", pinned: true } },
      { id: "second", verb: "update", argv: ["--task-id", "t2", "--pinned", "false"] },
    ])
    const res = (await invokeVerb("batch", ["--ops", ops], { client, runtime: stubRuntime() })) as {
      ok: boolean
      count: number
      succeeded: number
      failures: number
      results: Array<{ index: number; id?: string; verb: string; ok: boolean; result?: unknown }>
    }

    expect(overlap).toBe(true)
    expect(res).toMatchObject({ ok: true, count: 2, succeeded: 2, failures: 0 })
    expect(res.results.map((r) => [r.index, r.id, r.verb, r.ok])).toEqual([
      [0, "first", "update", true],
      [1, "second", "update", true],
    ])
  })

  it("counts an op as failed when its own result says so, and keeps that result", async () => {
    const client = new FakeClient({
      "task.delete": () => ({ taskId: "a", queued: true }),
      "task.list": () => ({ tasks: [{ id: "a", deletion: { phase: "error", error: "locked" } }] }),
      "task.pin": () => {
        throw new Error("task not found: b")
      },
    })
    const ops = JSON.stringify([
      { verb: "delete", params: { "task-id": "a", wait: true } },
      { verb: "update", params: { "task-ids": "b", pinned: true } },
    ])
    expect(await invokeVerb("batch", ["--ops", ops], { client, runtime: stubRuntime() })).toMatchObject({
      ok: false,
      succeeded: 0,
      failures: 2,
      results: [
        { ok: false, result: { status: "failed", error: "locked" } },
        { ok: false, result: { failures: 1 } },
      ],
    })
    const stopped = await invokeVerb("batch", ["--ops", ops, "--stop-on-error"], { client, runtime: stubRuntime() })
    expect(stopped).toMatchObject({ failures: 1, skipped: 1 })
  })

  it("parses NDJSON ops and honors --sequential ordering", async () => {
    const order: string[] = []
    const client = new FakeClient({
      "task.pin": (payload) => {
        order.push((payload as { taskId: string }).taskId)
        return {}
      },
    })
    const ndjson = [
      JSON.stringify({ verb: "update", params: { "task-id": "a", pinned: true } }),
      "",
      JSON.stringify({ verb: "update", params: { "task-id": "b", pinned: true } }),
    ].join("\n")
    const res = (await invokeVerb("batch", ["--ops", ndjson, "--sequential"], {
      client,
      runtime: stubRuntime(),
    })) as { ok: boolean; count: number; succeeded: number }

    expect(order).toEqual(["a", "b"])
    expect(res).toMatchObject({ ok: true, count: 2, succeeded: 2 })
  })

  it("--stop-on-error halts after the first failure and marks the rest skipped", async () => {
    const seen: string[] = []
    const client = new FakeClient({
      "task.delete": (payload) => {
        const id = (payload as { taskId: string }).taskId
        seen.push(id)
        if (id === "b") throw new Error("DIRTY_WORKTREE: dirty")
        return { taskId: id, queued: true }
      },
    })
    const ops = JSON.stringify([
      { verb: "delete", params: { "task-id": "a" } },
      { verb: "delete", params: { "task-id": "b" } },
      { verb: "delete", params: { "task-id": "c" } },
    ])
    const res = (await invokeVerb("batch", ["--ops", ops, "--stop-on-error"], {
      client,
      runtime: stubRuntime(),
    })) as {
      ok: boolean
      count: number
      succeeded: number
      failures: number
      skipped: number
      results: Array<{ index: number; ok: boolean; skipped?: boolean; error?: { code: string } }>
    }

    expect(seen).toEqual(["a", "b"])
    expect(res).toMatchObject({ ok: false, count: 3, succeeded: 1, failures: 1, skipped: 1 })
    expect(res.results[0]?.ok).toBe(true)
    expect(res.results[1]?.error?.code).toBe("DIRTY_WORKTREE")
    expect(res.results[2]).toMatchObject({ index: 2, ok: false, skipped: true })
  })

  it("refuses nested batch, cliOnly verbs inside batch, and remote file/stdin reads", async () => {
    const client = new FakeClient({})
    await expectApiError(
      () =>
        invokeVerb("batch", ["--ops", JSON.stringify([{ verb: "batch", params: { ops: "[]" } }])], {
          client,
          runtime: stubRuntime(),
        }),
      "BAD_FLAG",
    )
    const cliOnlyRes = (await invokeVerb(
      "batch",
      ["--ops", JSON.stringify([{ verb: "watch", params: { "task-ids": "a" } }])],
      { client, runtime: stubRuntime() },
    )) as { ok: boolean; failures: number; results: Array<{ ok: boolean; error?: { code: string } }> }
    expect(cliOnlyRes).toMatchObject({ ok: false, failures: 1 })
    expect(cliOnlyRes.results[0]?.error?.code).toBe("CLI_ONLY_VERB")

    const remoteErr = await executeVerb(
      "batch",
      { params: {} },
      { client, caller: REMOTE_CALLER, runtime: stubRuntime() },
    )
    expect(remoteErr).toMatchObject({ ok: false, error: { code: "BAD_FLAG" } })
  })

  it("runs over executeVerb (socket/bridge) via params.ops", async () => {
    const client = new FakeClient({
      "task.delete": (p) => ({ taskId: (p as { taskId: string }).taskId, queued: true }),
    })
    const envelope = await executeVerb(
      "batch",
      { params: { ops: JSON.stringify([{ verb: "delete", params: { "task-id": "t1" } }]) } },
      { client, caller: REMOTE_CALLER, runtime: stubRuntime() },
    )
    expect(envelope).toMatchObject({
      ok: true,
      result: { ok: true, count: 1, succeeded: 1, failures: 0 },
    })
  })

  it("rejects conflicting concurrency flags", async () => {
    const client = new FakeClient({})
    const err = await invokeVerb("batch", ["--ops", "[]", "--concurrency", "4", "--sequential"], {
      client,
      runtime: stubRuntime(),
    }).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).code).toBe("CONFLICTING_FLAGS")
  })
})
