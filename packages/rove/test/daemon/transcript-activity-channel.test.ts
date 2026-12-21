import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { type DaemonServer, startDaemonServer } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"

function fakeOrchestrator(worktreePath: string): Orchestrator {
  const task: Task = {
    id: toTaskId("t1"),
    title: "t1",
    repo: "/repo",
    branch: "t1",
    worktreePath,
    vendor: "claude",
    status: "backlog",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  } as Task
  return {
    subscribeTasks: (listener: (snapshot: unknown[]) => void) => {
      listener([task])
      return () => {}
    },
    listTasks: () => [task],
    getTask: (id: string) => (id === task.id ? task : undefined),
    settleProjectRows: async () => {},
  } as unknown as Orchestrator
}

async function waitFor(cond: () => boolean): Promise<void> {
  const deadline = Date.now() + 2000
  while (!cond() && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 20))
  }
}

describe("transcript.activity channel (daemon → client)", () => {
  let dir: string
  let socketPath: string
  let pidPath: string
  let server: DaemonServer | null
  let savedHome: string | undefined

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "rove-ta-chan-"))
    socketPath = join(dir, "daemon.sock")
    pidPath = join(dir, "daemon.pid")
    savedHome = process.env.ROVE_HOME_DIR
    process.env.ROVE_HOME_DIR = dir
    server = null
  })

  afterEach(async () => {
    vi.useRealTimers()
    if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
    else process.env.ROVE_HOME_DIR = savedHome
    await server?.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  })

  it("advertises transcript.activity in hello.capabilities", async () => {
    server = await startDaemonServer(() => fakeOrchestrator(dir), {
      runtime: daemonRuntime,
      socketPath,
      pidPath,
      homeDir: dir,
      updatePollMs: 0,
      autoTitlePollMs: 0,
      prStatusPollMs: 0,
      uiPrefsDebounceMs: 0,
      keybindingsDebounceMs: 0,
      worktreeChangesTickMs: 0,
      transcriptActivityTickMs: 0,
    })

    const client = new RoveDaemonClient(socketPath)
    const hello = await client.request<{ capabilities?: string[] }>("hello", {})
    expect(hello.capabilities).toContain("transcript.activity")
    client.close()
  })

  it("replays the collector's last value to a late subscriber", async () => {
    server = await startDaemonServer(() => fakeOrchestrator(dir), {
      runtime: daemonRuntime,
      socketPath,
      pidPath,
      homeDir: dir,
      updatePollMs: 0,
      autoTitlePollMs: 0,
      prStatusPollMs: 0,
      uiPrefsDebounceMs: 0,
      keybindingsDebounceMs: 0,
      worktreeChangesTickMs: 0,
      transcriptActivityTickMs: 25,
    })

    const first = new RoveDaemonClient(socketPath)
    let firstPayload: { activity?: Record<string, unknown> } | undefined
    first.on("transcript.activity", (frame) => {
      firstPayload = frame.payload as { activity?: Record<string, unknown> }
    })
    await first.subscribe({ role: "gui" })
    await waitFor(() => firstPayload?.activity?.[dir] !== undefined)
    expect(firstPayload?.activity?.[dir]).toEqual({ mtimeMs: 0, completionId: null, completionAt: 0 })

    const late = new RoveDaemonClient(socketPath)
    let latePayload: { activity?: Record<string, unknown> } | undefined
    late.on("transcript.activity", (frame) => {
      latePayload = frame.payload as { activity?: Record<string, unknown> }
    })
    await late.subscribe({ role: "pane" })
    await waitFor(() => latePayload?.activity?.[dir] !== undefined)
    expect(latePayload?.activity?.[dir]).toEqual({ mtimeMs: 0, completionId: null, completionAt: 0 })

    first.close()
    late.close()
  })

  it("publishes nothing until a subscriber exists (hasSubscribers gate)", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
    server = await startDaemonServer(() => fakeOrchestrator(dir), {
      runtime: daemonRuntime,
      socketPath,
      pidPath,
      homeDir: dir,
      updatePollMs: 0,
      autoTitlePollMs: 0,
      prStatusPollMs: 0,
      uiPrefsDebounceMs: 0,
      keybindingsDebounceMs: 0,
      worktreeChangesTickMs: 0,
      transcriptActivityTickMs: 25,
    })

    await vi.advanceTimersByTimeAsync(150)

    const client = new RoveDaemonClient(socketPath)
    let payload: { activity?: Record<string, unknown> } | undefined
    client.on("transcript.activity", (frame) => {
      payload = frame.payload as { activity?: Record<string, unknown> }
    })
    await client.subscribe({ role: "gui" })
    await vi.advanceTimersByTimeAsync(25)
    await waitFor(() => payload?.activity?.[dir] !== undefined)
    expect(payload?.activity?.[dir]).toEqual({ mtimeMs: 0, completionId: null, completionAt: 0 })
    client.close()
  })
})
