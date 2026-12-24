import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import type { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { afterEach, describe, expect, it, vi } from "vitest"
import { bootDaemonHarness, waitFor } from "./harness.ts"

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()?.()
})

interface Fixture {
  readonly task: Task
  readonly orch: Orchestrator
  readonly client: RoveDaemonClient
  readonly events: ReadonlyArray<{ name: string; payload: unknown }>
  sawPhase(phase: string): boolean
  notices(): Array<{ title: string; body?: string; kind: string; taskId?: string }>
}

async function boot(worktrees: Partial<GitWorktreeManager>): Promise<Fixture> {
  const home = await mkdtemp(join(tmpdir(), "rove-delete-background-"))
  const store = new TaskIndexStore({ homeDir: home })
  await store.load()
  const task = await store.create({
    repo: "/repo",
    title: "large task",
    branch: "rove/large-task",
    worktreePath: "/wt/large-task",
    status: "backlog",
    kind: "task",
    vendor: "claude",
  })
  const orch = new Orchestrator({
    store,
    worktrees: { pendingWork: async () => ({ dirty: [], ignored: [] }), ...worktrees } as GitWorktreeManager,
  })
  const harness = await bootDaemonHarness({ orchestrator: orch })
  const client = harness.client()
  cleanups.push(async () => {
    await harness.close()
    orch.dispose()
    await rm(home, { recursive: true, force: true })
  })
  const events: Array<{ name: string; payload: unknown }> = []
  client.on("*", (frame) => {
    events.push({ name: frame.name, payload: frame.payload })
  })
  await client.connect()
  await client.subscribe()
  return {
    task,
    orch,
    client,
    events,
    sawPhase(phase) {
      return events.some(
        (event) =>
          event.name === "task.snapshot" &&
          (event.payload as { tasks?: Array<{ id: string; deletion?: { phase?: string } }> }).tasks?.some(
            (row) => row.id === task.id && row.deletion?.phase === phase,
          ),
      )
    },
    notices() {
      return events
        .filter((event) => event.name === "notice.event")
        .map((event) => event.payload as { title: string; body?: string; kind: string; taskId?: string })
    },
  }
}

describe("background deletion over the daemon socket", () => {
  it("broadcasts the accepted deletion before it destroys anything", async () => {
    let releaseRemoval: (() => void) | undefined
    const remove = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseRemoval = resolve
        }),
    )
    const f = await boot({ remove })
    cleanups.push(async () => releaseRemoval?.())

    await f.client.request("task.delete", { taskId: f.task.id })

    await vi.waitFor(() => expect(remove).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(f.sawPhase("queued")).toBe(true))
    expect(f.orch.getTask(f.task.id)).toBeDefined()

    releaseRemoval?.()
    expect(await waitFor(() => f.orch.getTask(f.task.id) === undefined)).toBe(true)
  })

  it("restores the row and says why when the removal fails", async () => {
    const f = await boot({
      remove: vi.fn(async () => {
        throw new Error("worktree is locked")
      }),
    })

    await f.client.request("task.delete", { taskId: f.task.id })

    expect(await waitFor(() => f.orch.getTask(f.task.id)?.deletion?.phase === "error")).toBe(true)
    await vi.waitFor(() => expect(f.notices()).toHaveLength(1))
    const [toast] = f.notices()
    expect(toast?.kind).toBe("error")
    expect(toast?.taskId).toBe(f.task.id)
    expect(toast?.title).toContain("large task")
    expect(toast?.body).toContain("worktree is locked")
  })

  it("publishes no deletion at all when the request is refused", async () => {
    const remove = vi.fn(async () => {})
    const f = await boot({ pendingWork: async () => ({ dirty: ["notes.md"], ignored: [] }), remove })

    await expect(f.client.request("task.delete", { taskId: f.task.id })).rejects.toThrow()

    expect(f.sawPhase("queued")).toBe(false)
    expect(f.sawPhase("running")).toBe(false)
    expect(f.orch.getTask(f.task.id)?.deletion).toBeUndefined()
    expect(remove).not.toHaveBeenCalled()
  })
})
