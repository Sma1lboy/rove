import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { describe, expect, it } from "vitest"
import { FakeClient, expectApiError, openedTab, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

const runtime = stubRuntime({ openTab: openedTab })

async function captureStdout<T>(fn: () => Promise<T>): Promise<{ result: T; lines: unknown[] }> {
  const written: string[] = []
  const original = process.stdout.write.bind(process.stdout)
  // biome-ignore lint/suspicious/noExplicitAny: the write overload set is not worth reproducing
  process.stdout.write = ((chunk: any) => {
    written.push(String(chunk))
    return true
  }) as typeof process.stdout.write
  try {
    const result = await fn()
    return {
      result,
      lines: written
        .join("")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l)),
    }
  } finally {
    process.stdout.write = original
  }
}

describe("watch", () => {
  const event = (over: Record<string, unknown> = {}) => ({
    taskId: "t1",
    tabId: "tab-1",
    state: "running",
    at: 1000,
    ...over,
  })

  it("streams one line per transition and stops at the first --until state", async () => {
    const client = new FakeClient()
    client.replay.push(
      { channel: "engine-state", payload: event() as never },
      { channel: "engine-state", payload: event({ tabId: undefined }) as never },
      { channel: "engine-state", payload: event({ state: "dead", at: 2000 }) as never },
    )
    const { result, lines } = await captureStdout(() =>
      invokeVerb("watch", ["--task-ids", "t1", "--until", "dead"], { client, runtime }),
    )
    expect(lines).toEqual([
      { taskId: "t1", tabId: "tab-1", state: "running", at: 1000 },
      { taskId: "t1", state: "running", at: 1000 },
      { taskId: "t1", tabId: "tab-1", state: "dead", at: 2000 },
    ])
    expect(result).toMatchObject({ ok: true, events: 3, matched: { taskId: "t1", state: "dead" } })
  })

  it("prints one line per DISTINCT event, even when an unrelated publish separates two identical ones", async () => {
    const client = new FakeClient()
    client.replay.push(
      { channel: "engine-state", payload: event() as never },
      { channel: "engine-state", payload: event({ tabId: undefined }) as never },
      { channel: "engine-state", payload: event() as never },
      { channel: "engine-state", payload: event({ state: "dead", at: 2000 }) as never },
    )
    const { lines } = await captureStdout(() =>
      invokeVerb("watch", ["--task-ids", "t1", "--until", "dead"], { client, runtime }),
    )
    expect(lines).toHaveLength(3)
  })

  it("refuses a state that does not exist, instead of waiting forever for it", async () => {
    await expectApiError(
      () => invokeVerb("watch", ["--task-ids", "t1", "--until", "died"], { client: new FakeClient(), runtime }),
      "BAD_FLAG",
      /died/,
    )
  })

  it("times out with the state it was waiting for, not silence", async () => {
    await expectApiError(
      () =>
        invokeVerb("watch", ["--task-ids", "t1", "--until", "dead", "--timeout", "30"], {
          client: new FakeClient(),
          runtime,
        }),
      "WATCH_TIMEOUT",
      /dead/,
    )
  })

  it("needs a target", async () => {
    await expectApiError(
      () => invokeVerb("watch", ["--until", "dead"], { client: new FakeClient(), runtime }),
      "MISSING_TARGET",
    )
  })
})

describe("update --status --report-*", () => {
  it("carries the worker's claim alongside the status, in one call", async () => {
    const client = new FakeClient({ "task.status": () => ({}) })
    await invokeVerb(
      "update",
      [
        "--task-id",
        "t1",
        "--status",
        "done",
        "--report-branch",
        "fix/x",
        "--report-pr",
        "921",
        "--report-summary",
        "did it",
      ],
      { client, runtime },
    )
    expect(client.requests[0]?.payload).toEqual({
      taskId: "t1",
      status: "done",
      reportBranch: "fix/x",
      reportPr: 921,
      reportSummary: "did it",
    })
  })

  it("sends no report fields when none were given", async () => {
    const client = new FakeClient({ "task.status": () => ({}) })
    await invokeVerb("update", ["--task-id", "t1", "--status", "done"], { client, runtime })
    expect(client.requests[0]?.payload).toEqual({
      taskId: "t1",
      status: "done",
      reportBranch: undefined,
      reportPr: undefined,
      reportSummary: undefined,
    })
  })
})

describe("add --worktree-name", () => {
  it("passes the chosen directory name through to the create", async () => {
    const client = new FakeClient({ "task.create": () => ({ taskId: "t1", task: taskFixture() }) })
    await invokeVerb("add", ["--repo", "/repo/x", "--worktree-name", "probe-1", "--start"], { client, runtime })
    expect(client.requests[0]?.payload).toMatchObject({ worktreeName: "probe-1" })
  })

  it("refuses to share one directory name across a parallel round", async () => {
    await expectApiError(
      () =>
        invokeVerb("add", ["--repo", "/repo/x", "--count", "2", "--prompt", "hi", "--worktree-name", "probe-1"], {
          client: new FakeClient(),
          runtime,
        }),
      "BAD_FLAG",
      /--worktree-name names ONE directory/,
    )
  })
})
