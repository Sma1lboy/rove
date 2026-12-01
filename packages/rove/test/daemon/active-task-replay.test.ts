import { afterEach, describe, expect, it } from "vitest"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator, waitFor } from "./harness.ts"

describe("active-task connect-time replay", () => {
  let h: DaemonHarness

  afterEach(async () => {
    await h.close()
  })

  async function replayedActiveTask(taskId: string | null): Promise<string | null | undefined> {
    h = await bootDaemonHarness({
      orchestrator: fakeOrchestrator({ activeTaskSignal: () => () => taskId }),
    })
    const client = h.client()
    let seen: string | null | undefined
    let arrived = false
    client.on("active-task", (frame) => {
      seen = (frame.payload as { taskId?: string | null }).taskId
      arrived = true
    })
    await client.subscribe()
    await waitFor(() => arrived)
    client.close()
    return arrived ? seen : undefined
  }

  it("a fresh daemon replays the orchestrator's restored focus", async () => {
    expect(await replayedActiveTask("task-42")).toBe("task-42")
  })

  it("no persisted focus replays an explicit null, not a cold channel", async () => {
    expect(await replayedActiveTask(null)).toBeNull()
  })
})
