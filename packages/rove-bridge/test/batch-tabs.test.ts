import { afterEach, describe, expect, test } from "bun:test"
import { AUTH, connect, fakeOps, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)

describe("tasks.tabs", () => {
  test("returns tabsByTask for multiple tasks while keeping task.tabs intact", async () => {
    const h = start({
      ops: {
        ...fakeOps(),
        tabs: async (taskId) => [
          {
            id: `${taskId}-tab`,
            kind: "shell",
            title: taskId,
            alive: true,
            engineName: null,
            conversation: null,
            engineAlive: null,
          },
        ],
      },
    })
    const c = await connect(h.url, AUTH)
    const batch = await c.call("tasks.tabs", { taskIds: ["A", "B", "A"] })
    expect(batch).toMatchObject({
      ok: true,
      result: {
        tabsByTask: {
          A: [{ id: "A-tab" }],
          B: [{ id: "B-tab" }],
        },
      },
    })
    const single = await c.call("task.tabs", { taskId: "A" })
    expect(single).toMatchObject({ ok: true, result: { tabs: [{ id: "A-tab" }] } })
    expect((await c.call("tasks.tabs", { taskIds: "A" })).error?.code).toBe("BAD_ARGS")
  })
})
