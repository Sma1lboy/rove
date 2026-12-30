import { changeEngineAction, runningEngineOf } from "@/tui-react/workspace/actions/change-engine-action"
import { tabsByTask } from "@/tui-react/workspace/tabs/terminal-tabs-shared"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { describe, expect, test } from "vitest"

describe("changing a running engine", () => {
  test("a change that works says nothing, and one that fails says so once", async () => {
    const said: string[] = []
    const run = (call: () => Promise<unknown>) =>
      changeEngineAction({ call, notifyError: (message) => said.push(message), t: (key) => key })
    await run(async () => ({ applied: "after-turn" }))
    expect(said).toEqual([])
    await run(() => Promise.reject(new Error("no")))
    expect(said).toEqual(["tasks.toast.switchEngineFailed"])
  })

  test("a session nothing was said in yet still asks its engine to change", () => {
    const task = { id: "t-new", vendor: "claude", modelEffort: "medium" } as unknown as Task
    const tab = { kind: "engine", id: "tab-1", title: null, ordinal: 1, sessionId: "s-1", spawned: false } as const
    tabsByTask.set("t-new", { tabs: [tab], activeId: "tab-1", nextOrdinal: 2 })
    try {
      const deps = {} as Parameters<typeof runningEngineOf>[0]
      expect(runningEngineOf(deps, task)).toMatchObject({ vendor: "claude", modelEffort: "medium" })
    } finally {
      tabsByTask.delete("t-new")
    }
  })
})
