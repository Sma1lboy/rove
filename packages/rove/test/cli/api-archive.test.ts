import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { describe, expect, it } from "vitest"
import { FakeClient, stubRuntime } from "./api-handler-fixtures.ts"

function daemon() {
  return new FakeClient({ "task.archive": () => ({ archived: ["child", "t1"] }) })
}

describe("archive verbs", () => {
  it("archive hides the subtree and names every task it hid", async () => {
    const client = daemon()
    const result = await invokeVerb("archive", ["--task-id", "t1"], { client, runtime: stubRuntime() })
    expect(result).toEqual({ taskId: "t1", archived: true, ids: ["child", "t1"] })
    expect(client.requests).toEqual([{ name: "task.archive", payload: { taskId: "t1", archived: true, force: false } }])
  })

  it("--force passes through to the daemon", async () => {
    const client = daemon()
    await invokeVerb("archive", ["--task-id", "t1", "--force"], { client, runtime: stubRuntime() })
    expect(client.requests[0]?.payload).toEqual({ taskId: "t1", archived: true, force: true })
  })

  it("unarchive restores and never forces", async () => {
    const client = daemon()
    const result = await invokeVerb("unarchive", ["--task-id", "t1"], { client, runtime: stubRuntime() })
    expect(result).toEqual({ taskId: "t1", archived: false, ids: ["child", "t1"] })
    expect(client.requests[0]?.payload).toEqual({ taskId: "t1", archived: false, force: false })
  })

  it("--dry-run only asks, and unarchive --only names what comes back", async () => {
    const client = new FakeClient({
      "task.archive": () => ({ archived: ["t1"], changed: ["t1"] }),
      "task.archivePreflight": () => ({ tasks: [{ taskId: "t1", live: 1 }] }),
    })
    const runtime = stubRuntime()
    const asked = await invokeVerb("archive", ["--task-id", "t1", "--dry-run"], { client, runtime })
    expect(asked).toEqual({ tasks: [{ taskId: "t1", live: 1 }] })
    expect(client.requests).toEqual([{ name: "task.archivePreflight", payload: { taskIds: ["t1"] } }])
    await invokeVerb("unarchive", ["--task-id", "t1", "--only", "t1,c"], { client, runtime })
    expect(client.requests[1]?.payload).toEqual({ taskId: "t1", archived: false, force: false, only: ["t1", "c"] })
  })

  it("--promote-children names the children it moved up, and unarchive --adopt puts them back", async () => {
    const client = new FakeClient({ "task.archive": () => ({ archived: ["t1"], changed: ["t1"], promoted: ["c"] }) })
    const runtime = stubRuntime()
    const result = await invokeVerb("archive", ["--task-id", "t1", "--promote-children"], { client, runtime })
    expect(result).toEqual({ taskId: "t1", archived: true, ids: ["t1"], changed: ["t1"], promoted: ["c"] })
    await invokeVerb("unarchive", ["--task-id", "t1", "--only", "t1", "--adopt", "c"], { client, runtime })
    expect(client.requests[1]?.payload).toEqual({
      taskId: "t1",
      archived: false,
      force: false,
      only: ["t1"],
      adopt: ["c"],
    })
  })

  it("a busy refusal surfaces as TASK_BUSY so a script can retry with --force", async () => {
    const client = new FakeClient({
      "task.archive": () => {
        throw new Error("TASK_BUSY: an engine is still working or waiting on you in t1")
      },
    })
    await expect(invokeVerb("archive", ["--task-id", "t1"], { client, runtime: stubRuntime() })).rejects.toMatchObject({
      code: "TASK_BUSY",
      message: "an engine is still working or waiting on you in t1",
    })
  })
})
