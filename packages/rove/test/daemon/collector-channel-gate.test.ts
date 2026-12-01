import { afterEach, describe, expect, it, vi } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator, waitFor } from "./harness.ts"

const TASKS = [{ id: "t1", repo: "/repo", worktreePath: "/repo/wt" }]

describe("collector gate honours the subscriber's channel filter", () => {
  let h: DaemonHarness
  let runs = 0

  afterEach(async () => {
    vi.useRealTimers()
    await h.close()
  })

  async function boot(): Promise<DaemonHarness> {
    runs = 0
    return bootDaemonHarness({
      orchestrator: fakeOrchestrator({ listTasks: () => TASKS }),
      server: {
        worktreeChangesTickMs: 15,
        runtime: {
          ...daemonRuntime,
          runWorktreeStatus: async () => {
            runs++
            return { added: 1, deleted: 0 }
          },
        },
      },
    })
  }

  it("a pane subscribed to unrelated channels never starts the worktree-changes poller", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
    h = await boot()

    const pane = h.client()
    await pane.connect()
    await pane.subscribe({ role: "pane", channels: ["ui-prefs", "keybindings"] })

    await vi.advanceTimersByTimeAsync(300)
    expect(runs).toBe(0)

    pane.close()
  })

  it("a subscriber that DOES ask for worktree.changes starts it", async () => {
    h = await boot()

    const pane = h.client()
    await pane.connect()
    await pane.subscribe({ role: "pane", channels: ["worktree.changes"] })

    expect(await waitFor(() => runs > 0)).toBe(true)
    pane.close()
  })

  it("an unfiltered subscriber still starts it (back-compat)", async () => {
    h = await boot()

    const gui = h.client()
    await gui.connect()
    await gui.subscribe({ role: "gui" })

    expect(await waitFor(() => runs > 0)).toBe(true)
    gui.close()
  })
})
