import { expect, it } from "vitest"
import { bootDaemonHarness, fakeOrchestrator, waitFor } from "./harness.ts"

it("a worktree-only checkout is listed once it has a tab", async () => {
  const task = { id: "w", worktreePath: "/w", worktreeOnly: true as boolean | undefined }
  const harness = await bootDaemonHarness({
    orchestrator: fakeOrchestrator({
      listTasks: () => [task],
      getTask: () => task,
      setWorktreeOnly: async (_id: string, on: boolean) => {
        task.worktreeOnly = on || undefined
      },
    }),
  })
  try {
    const client = harness.client()
    await client.connect()
    const tabs = [{ id: "tab-1", ordinal: 1, kind: "command" }]
    await client.request("tabs.apply", { taskId: "w", ops: [{ op: "seed", state: { tabs, nextOrdinal: 2 } }] })
    expect(await waitFor(() => task.worktreeOnly === undefined)).toBe(true)
  } finally {
    await harness.close()
  }
})
