import { beforeEach, describe, expect, test } from "bun:test"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { forkFirstTab } from "../../src/tui-react/workspace/handoff/fork-chat-tab"
import { runSpawnChild } from "../../src/tui-react/workspace/handoff/quick-fork"
import { tabsByTask } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"

function stub(fail?: Error) {
  const spawned: unknown[] = []
  const steps: string[] = []
  const errors: string[] = []
  return {
    spawned,
    steps,
    errors,
    orch: {
      async spawnChildTask(input: unknown) {
        if (fail) throw fail
        spawned.push(input)
        return { task: { id: toTaskId("kid") } as Task }
      },
    },
    hooks: {
      selectTask: (id: string) => {
        steps.push(`select ${id} tabs=${tabsByTask.has(id)}`)
      },
      enterTask: async (id: string) => {
        steps.push(`enter ${id}`)
      },
      notifyError: (message: string) => errors.push(message),
    },
  }
}

describe("runSpawnChild", () => {
  beforeEach(() => tabsByTask.clear())

  test("spawns a child that shares the directory, then selects and enters it", async () => {
    const s = stub()
    const id = await runSpawnChild(s.orch, { parentTaskId: "parent", vendor: "codex" }, s.hooks)

    expect(id).toBe("kid")
    expect(s.spawned).toEqual([{ parentTaskId: "parent", worktree: false, vendor: "codex" }])
    expect(s.steps).toEqual(["select kid tabs=false", "enter kid"])
  })

  test("a native fork's first tab is written before the child is shown", async () => {
    const s = stub()
    const tabs = forkFirstTab("claude", "claude", "src-session")
    await runSpawnChild(s.orch, { parentTaskId: "parent", vendor: "claude", tabs }, s.hooks)

    expect(s.steps[0]).toBe("select kid tabs=true")
    expect(tabsByTask.get("kid")?.tabs[0]).toMatchObject({ id: "tab-1", forkFrom: "src-session", vendor: "claude" })
  })

  test("a refused spawn is reported and nothing is selected", async () => {
    const s = stub(new Error("REMOTE_PARENT_UNSUPPORTED: lives on a remote project"))
    const id = await runSpawnChild(s.orch, { parentTaskId: "parent", vendor: "claude" }, s.hooks)

    expect(id).toBeUndefined()
    expect(s.steps).toEqual([])
    expect(s.errors).toHaveLength(1)
    expect(s.errors[0]).toContain("lives on a remote project")
  })
})
