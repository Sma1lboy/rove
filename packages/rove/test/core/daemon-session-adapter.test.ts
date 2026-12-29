import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { headlessLivePath } from "@sma1lboy/rove-core/engine/headless/live.ts"
import type { EnginePresence } from "@sma1lboy/rove-core/engine/session/session-engine-presence.ts"
import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc.ts"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  close: vi.fn(),
  ensureHost: vi.fn(),
  openHost: vi.fn(),
  ensureEngine: vi.fn(async () => ({ alive: true, created: true })),
  listSessions: vi.fn(async () => [{ key: "task-3::tab-1", alive: true }]),
  findEngineKey: vi.fn(
    (sessions: readonly { key: string; alive?: boolean }[], taskId: string) =>
      sessions.find((s) => s.alive && s.key.startsWith(`${taskId}::`))?.key ?? null,
  ),
  taskKeys: vi.fn(() => ["task-3::tab-1"]),
  killSessions: vi.fn(async () => {}),
  deliver: vi.fn(async () => ({ bytes: 1 })),
  enginePresence: vi.fn(async (): Promise<EnginePresence> => ({ kind: "engine", vendor: "claude" })),
  awaitEngineProcess: vi.fn(
    async (): Promise<{ pid: number; vendor: "claude" } | null> => ({ pid: 4242, vendor: "claude" }),
  ),
  startFailure: vi.fn(async () => ({
    reason: "Claude is not signed in",
    failure: { cause: "signIn", engine: "Claude" },
  })),
  paste: vi.fn(async (): Promise<{ bytes: number } | null> => ({ bytes: 1 })),
  buildLaunch: vi.fn(
    (input: {
      task: { id: string }
      argv?: readonly string[]
      promptIntent?: { prompt?: string }
    }): { key: string; command: string[]; firstMessage?: string } => ({
      key: `${input.task.id}::tab-1`,
      command: ["/bin/zsh", "-ilc", "claude 'repo prompt'"],
    }),
  ),
}))

vi.mock("@sma1lboy/rove-core/engine/session/hosted-session.ts", () => ({
  ensureHostedSessionHost: mocks.ensureHost,
  openHostedSessionHost: mocks.openHost,
  ensureHostedEngine: mocks.ensureEngine,
  listHostedSessions: mocks.listSessions,
  findHostedEngineKey: mocks.findEngineKey,
  hostedTaskKeys: mocks.taskKeys,
  killHostedSessions: mocks.killSessions,
  deliverToHostedKey: mocks.deliver,
  awaitEngineProcess: mocks.awaitEngineProcess,
  hostedStartFailure: mocks.startFailure,
  pastePromptWhenEngineUp: mocks.paste,
}))
vi.mock("@sma1lboy/rove-core/engine/session/session-launch.ts", () => ({ buildEngineSessionLaunch: mocks.buildLaunch }))
vi.mock("@sma1lboy/rove-core/engine/session/session-engine-presence.ts", () => ({
  enginePresence: mocks.enginePresence,
}))

import {
  deliverPromptToLiveEngineAdapter,
  deliverPromptToLiveEngineDetailedAdapter,
  deliverPromptToLiveEngineTabDetailedAdapter,
  ensureTaskSessionAdapter,
  startTaskSessionWithPromptAdapter,
  tearDownTaskSessionAdapter,
} from "../../src/core/daemon-session-adapter.ts"

function link(heldSessionId?: string): DaemonRpcClient {
  return {
    request: vi.fn(async <T>(name: string, payload?: unknown): Promise<T> => {
      if (name === "tabs.get" && heldSessionId) {
        const tab = { kind: "engine", id: "tab-1", title: null, ordinal: 1, sessionId: heldSessionId, spawned: true }
        return { state: { tabs: [tab], activeId: "tab-1", nextOrdinal: 2 } } as T
      }
      if (name === "task.get") {
        return {
          task: {
            id: (payload as { taskId: string }).taskId,
            repo: "/repo/rove",
            kind: "task",
            vendor: "claude",
            worktreePath: "",
          },
        } as T
      }
      if (name === "task.ensureWorktree") return { worktreePath: "/worktrees/story" } as T
      return {} as T
    }),
  } as unknown as DaemonRpcClient
}

describe("daemon session adapter", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const host = { rpc: { request: vi.fn() }, close: mocks.close }
    mocks.ensureHost.mockResolvedValue(host)
    mocks.openHost.mockResolvedValue(host)
  })

  it("materializes the worktree and creates the canonical hosted session", async () => {
    await expect(ensureTaskSessionAdapter(link(), "task-1")).resolves.toEqual({
      session: "task-1::tab-1",
      worktreePath: "/worktrees/story",
    })
    expect(mocks.buildLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({ id: "task-1", kind: "task", vendor: "claude" }),
        worktreePath: "/worktrees/story",
        promptIntent: { kind: "repo-init" },
      }),
    )
    expect(mocks.ensureEngine).toHaveBeenCalledWith(expect.anything(), "/worktrees/story", expect.anything())
    expect(mocks.close).toHaveBeenCalledOnce()
  })

  it("an omp session the daemon starts is told to draw pictures", async () => {
    const real = await vi.importActual<{ buildEngineSessionLaunch: (typeof mocks)["buildLaunch"] }>(
      "@sma1lboy/rove-core/engine/session/session-launch.ts",
    )
    mocks.buildLaunch.mockImplementationOnce(real.buildEngineSessionLaunch)
    const daemon = link()
    vi.mocked(daemon.request).mockImplementation(async (name: string) => {
      const task = { id: "task-1", repo: "/repo/rove", kind: "task", vendor: "omp", worktreePath: "" }
      return (name === "task.get" ? { task } : { worktreePath: "/worktrees/story" }) as never
    })
    await ensureTaskSessionAdapter(daemon, "task-1")
    const launch = (mocks.ensureEngine.mock.calls[0] as unknown[])[2] as { command: string[] }
    expect(launch.command[2]).toContain("PI_KITTY_PLACEHOLDERS='1'")
  })

  it("launches an explicit first prompt as a new-task intent (branch-rename coda)", async () => {
    await expect(startTaskSessionWithPromptAdapter(link(), "task-1", "do the thing")).resolves.toEqual({
      started: true,
    })
    expect(mocks.buildLaunch).toHaveBeenCalledWith(
      expect.objectContaining({ promptIntent: { kind: "new-task", prompt: "do the thing" } }),
    )
  })

  it("forwards envPolicy and defaults routine tasks to baseline secret protection", async () => {
    const policy = { scrubEnv: true, envAllow: ["GITHUB_TOKEN"], blockedValues: ["sec-1"] }
    await expect(
      startTaskSessionWithPromptAdapter(link(), "task-1", "do the thing", { envPolicy: policy }),
    ).resolves.toEqual({ started: true })
    expect(mocks.buildLaunch).toHaveBeenCalledWith(expect.objectContaining({ envPolicy: policy }))

    const routineLink = {
      request: vi.fn(async <T>(name: string) => {
        if (name === "task.get") {
          return {
            task: {
              id: "task-r",
              repo: "/repo/rove",
              kind: "task",
              vendor: "claude",
              worktreePath: "/worktrees/routine",
              routine: { automationId: "auto-1" },
            },
          } as T
        }
        return {} as T
      }),
    } as unknown as DaemonRpcClient
    await expect(startTaskSessionWithPromptAdapter(routineLink, "task-r", "check")).resolves.toEqual({ started: true })
    expect(mocks.buildLaunch).toHaveBeenLastCalledWith(expect.objectContaining({ envPolicy: {} }))
  })

  it("reports a start only once the engine process is seen, and says why when it isn't", async () => {
    mocks.awaitEngineProcess.mockResolvedValueOnce(null)
    await expect(startTaskSessionWithPromptAdapter(link(), "task-1", "do the thing")).resolves.toEqual({
      started: false,
      error: "Claude is not signed in",
    })
    expect(mocks.awaitEngineProcess).toHaveBeenCalled()
  })

  it("pastes the prompt into a tab-1 that was already live, and fails loudly when it cannot", async () => {
    mocks.ensureEngine.mockResolvedValueOnce({ alive: true, created: false })
    await expect(startTaskSessionWithPromptAdapter(link(), "task-1", "do the thing")).resolves.toEqual({
      started: true,
    })
    expect(mocks.paste).toHaveBeenCalledWith(
      expect.anything(),
      "task-1::tab-1",
      "claude",
      "do the thing",
      expect.anything(),
    )

    mocks.ensureEngine.mockResolvedValueOnce({ alive: true, created: false })
    mocks.paste.mockResolvedValueOnce(null)
    const failed = await startTaskSessionWithPromptAdapter(link(), "task-1", "do the thing")
    expect(failed).toMatchObject({ started: false, error: expect.stringMatching(/^NOT_DELIVERED/) })
  })

  const launchedArgv = (call: number) => mocks.buildLaunch.mock.calls[call]?.[0].argv ?? []

  const launchedPrompt = (call: number) => mocks.buildLaunch.mock.calls[call]?.[0].promptIntent?.prompt

  it("reopens the conversation a stopped task's tab row holds, with the prompt meant for it", async () => {
    await expect(
      startTaskSessionWithPromptAdapter(link("s-1"), "task-1", "full prompt", { resumedPrompt: "as before" }),
    ).resolves.toEqual({ started: true, resumed: true })
    expect(mocks.buildLaunch).toHaveBeenCalledOnce()
    expect(launchedArgv(0)[0]).toBe("claude")
    expect(launchedArgv(0).slice(-2)).toEqual(["--resume", "s-1"])
    expect(launchedPrompt(0)).toBe("as before")
  })

  it("starts a new conversation when asked to, whatever the tab row holds", async () => {
    await expect(
      startTaskSessionWithPromptAdapter(link("s-1"), "task-1", "full prompt", { newConversation: true }),
    ).resolves.toEqual({ started: true })
    expect(mocks.buildLaunch).toHaveBeenCalledOnce()
    expect(launchedArgv(0)).not.toContain("--resume")
    expect(launchedPrompt(0)).toBe("full prompt")
  })

  it("starts a new conversation when the held one no longer opens, clearing the failed launch first", async () => {
    mocks.awaitEngineProcess.mockResolvedValueOnce(null)
    const client = link("s-gone")
    await expect(
      startTaskSessionWithPromptAdapter(client, "task-1", "full prompt", { resumedPrompt: "as before" }),
    ).resolves.toEqual({ started: true })
    expect(launchedPrompt(1)).toBe("full prompt")
    expect(mocks.killSessions).toHaveBeenCalledWith(expect.anything(), ["task-1::tab-1"], { wait: true })
    expect(launchedArgv(1)).toContain("--session-id")
    expect(launchedArgv(1)).not.toContain("--resume")
    const newId = launchedArgv(1)[launchedArgv(1).indexOf("--session-id") + 1]
    expect(client.request).toHaveBeenCalledWith("tabs.apply", {
      taskId: "task-1",
      ops: [{ op: "patch", id: "tab-1", set: { sessionId: newId, spawned: true } }],
    })
  })

  it("keeps the session when it cannot tell whether an engine runs in it, instead of closing it and starting another", async () => {
    mocks.ensureEngine.mockResolvedValueOnce({ alive: true, created: false })
    mocks.paste.mockResolvedValueOnce(null)
    mocks.listSessions.mockResolvedValueOnce([{ key: "task-1::tab-1", alive: true, pid: 4242 } as never])
    mocks.enginePresence.mockResolvedValueOnce({ kind: "unknown" })
    const outcome = await startTaskSessionWithPromptAdapter(link("held-1"), "task-1", "go on")
    expect(outcome).toMatchObject({ started: false, error: expect.stringMatching(/^NOT_DELIVERED/) })
    expect(mocks.killSessions).not.toHaveBeenCalled()
    expect(mocks.ensureEngine).toHaveBeenCalledOnce()
  })

  it("keeps the reopened conversation when its engine is at a menu, instead of closing it and starting another", async () => {
    mocks.buildLaunch.mockReturnValueOnce({ key: "task-1::tab-1", command: ["codex"], firstMessage: "go on" })
    mocks.paste.mockRejectedValueOnce(Object.assign(new Error("a menu is open"), { code: "AWAITING_PERMISSION" }))
    await expect(startTaskSessionWithPromptAdapter(link("held-1"), "task-1", "go on")).resolves.toEqual({
      started: false,
      error: "a menu is open",
      atMenu: true,
    })
    expect(mocks.killSessions).not.toHaveBeenCalled()
    expect(mocks.ensureEngine).toHaveBeenCalledOnce()
  })

  it("tells the queue, a routine and quota resume that the engine is at a menu, so none retries it as a lost session", async () => {
    mocks.listSessions.mockResolvedValue([{ key: "task-3::tab-1", alive: true, pid: 4242 } as never])
    mocks.deliver.mockRejectedValue(Object.assign(new Error("a menu is open"), { code: "AWAITING_PERMISSION" }))
    const target = { id: "task-3", vendor: "claude" as const, worktreePath: "/worktrees/story" }
    try {
      const atMenu = { outcome: "awaiting-permission", error: "a menu is open" }
      expect(await deliverPromptToLiveEngineTabDetailedAdapter({ ...target, tabId: "tab-1" }, "go")).toEqual(atMenu)
      expect(await deliverPromptToLiveEngineDetailedAdapter(target, "go")).toEqual(atMenu)
      await expect(deliverPromptToLiveEngineAdapter(target, "go")).rejects.toThrow("a menu is open")
    } finally {
      mocks.listSessions.mockResolvedValue([{ key: "task-3::tab-1", alive: true }])
      mocks.deliver.mockResolvedValue({ bytes: 1 })
    }
  })

  it("tells the queue and a routine that the engine exited before the message went in", async () => {
    mocks.listSessions.mockResolvedValue([{ key: "task-3::tab-1", alive: true, pid: 4242 } as never])
    mocks.deliver.mockRejectedValue(Object.assign(new Error("exited"), { code: "ENGINE_NOT_RUNNING" }))
    const target = { id: "task-3", vendor: "claude" as const, worktreePath: "/worktrees/story" }
    try {
      const gone = { outcome: "no-engine", tabId: "tab-1" }
      expect(await deliverPromptToLiveEngineTabDetailedAdapter({ ...target, tabId: "tab-1" }, "go")).toEqual(gone)
      expect(await deliverPromptToLiveEngineDetailedAdapter(target, "go")).toEqual(gone)
      expect(await deliverPromptToLiveEngineAdapter(target, "go")).toBe(false)
      for (const [, , , opts] of mocks.deliver.mock.calls.slice(-3) as unknown as unknown[][])
        expect(opts).toMatchObject({ engineBin: expect.arrayContaining(["claude"]) })
    } finally {
      mocks.listSessions.mockResolvedValue([{ key: "task-3::tab-1", alive: true }])
      mocks.deliver.mockResolvedValue({ bytes: 1 })
    }
  })

  it("tears down a task session best-effort", async () => {
    await tearDownTaskSessionAdapter("task-3")
    expect(mocks.killSessions).toHaveBeenCalledWith(expect.anything(), ["task-3::tab-1"], { wait: true })
    expect(mocks.close).toHaveBeenCalledOnce()
  })

  it("reuses materialized worktrees and rejects a failed materialization", async () => {
    const existing = {
      request: vi.fn(
        async <T>() =>
          ({
            task: { id: "task-4", repo: "/repo/rove", vendor: "claude", worktreePath: "/existing" },
          }) as T,
      ),
    } as unknown as DaemonRpcClient
    await expect(ensureTaskSessionAdapter(existing, "task-4")).resolves.toEqual({
      session: "task-4::tab-1",
      worktreePath: "/existing",
    })
    expect(mocks.ensureEngine).toHaveBeenCalledOnce()

    const missing = {
      request: vi.fn(
        async <T>(name: string) =>
          (name === "task.get"
            ? { task: { id: "task-5", repo: "/repo/rove", vendor: "claude", worktreePath: "" } }
            : { worktreePath: null }) as T,
      ),
    } as unknown as DaemonRpcClient
    await expect(ensureTaskSessionAdapter(missing, "task-5")).rejects.toThrow("has no worktree")
  })

  it("refuses to materialize a session for a task being deleted", async () => {
    const deleting = {
      request: vi.fn(
        async <T>() =>
          ({
            task: {
              id: "task-6",
              repo: "/repo/rove",
              vendor: "claude",
              worktreePath: "/worktrees/task-6",
              deletion: { phase: "running", force: false, requestedAt: "2026-07-15T00:00:00.000Z" },
            },
          }) as T,
      ),
    } as unknown as DaemonRpcClient

    await expect(ensureTaskSessionAdapter(deleting, "task-6")).rejects.toThrow("TASK_DELETING")
    expect(mocks.ensureEngine).not.toHaveBeenCalled()
  })

  it("does not paste into an alive PTY after its engine exited to the fallback shell", async () => {
    mocks.listSessions.mockResolvedValueOnce([{ key: "task-3::tab-1", alive: true, pid: 4242 } as never])
    mocks.enginePresence.mockResolvedValueOnce({ kind: "none" })

    await expect(
      deliverPromptToLiveEngineTabDetailedAdapter(
        { id: "task-3", tabId: "tab-1", vendor: "claude", worktreePath: "/worktrees/story" },
        "do not run this in zsh",
      ),
    ).resolves.toEqual({ outcome: "no-engine", tabId: "tab-1" })
    expect(mocks.enginePresence).toHaveBeenCalledWith(4242, expect.arrayContaining(["claude"]))
    expect(mocks.deliver).not.toHaveBeenCalled()
  })

  it("the routine runner refuses a tab whose engine exited to the fallback shell", async () => {
    mocks.listSessions.mockResolvedValueOnce([{ key: "task-3::tab-1", alive: true, pid: 4242 } as never])
    mocks.enginePresence.mockResolvedValueOnce({ kind: "none" })

    await expect(
      deliverPromptToLiveEngineDetailedAdapter(
        { id: "task-3", vendor: "claude", worktreePath: "/worktrees/story" },
        "clean up the stale branches",
      ),
    ).resolves.toEqual({ outcome: "no-engine", tabId: "tab-1" })
    expect(mocks.deliver).not.toHaveBeenCalled()
  })

  it("the quota-resume runner refuses the same tab", async () => {
    mocks.listSessions.mockResolvedValueOnce([{ key: "task-3::tab-1", alive: true, pid: 4242 } as never])
    mocks.enginePresence.mockResolvedValueOnce({ kind: "none" })

    await expect(
      deliverPromptToLiveEngineAdapter(
        { id: "task-3", vendor: "claude", worktreePath: "/worktrees/story" },
        "continue",
      ),
    ).resolves.toBe(false)
    expect(mocks.deliver).not.toHaveBeenCalled()
  })

  it("a LIVE engine still receives the routine's prompt", async () => {
    mocks.listSessions.mockResolvedValueOnce([{ key: "task-3::tab-1", alive: true, pid: 4242 } as never])

    await expect(
      deliverPromptToLiveEngineDetailedAdapter(
        { id: "task-3", vendor: "claude", worktreePath: "/worktrees/story" },
        "daily report please",
      ),
    ).resolves.toEqual({ outcome: "delivered", tabId: "tab-1" })
    expect(mocks.deliver).toHaveBeenCalled()
  })

  it("passes the custom engine's complete launch argv to the foreground gate", async () => {
    mocks.listSessions.mockResolvedValueOnce([{ key: "task-3::tab-1", alive: true, pid: 4242 } as never])

    await deliverPromptToLiveEngineTabDetailedAdapter(
      {
        id: "task-3",
        tabId: "tab-1",
        command: "env MODEL=sonnet /opt/tools/aider --yes",
        worktreePath: "/worktrees/story",
      },
      "safe prompt",
    )

    expect(mocks.enginePresence).toHaveBeenCalledWith(4242, ["env", "MODEL=sonnet", "/opt/tools/aider", "--yes"])
  })

  it("propagates an ambiguous delivery error after entering the PTY write", async () => {
    mocks.listSessions.mockResolvedValueOnce([{ key: "task-3::tab-1", alive: true, pid: 4242 } as never])
    mocks.deliver.mockRejectedValueOnce(new Error("transport lost after write"))

    await expect(
      deliverPromptToLiveEngineTabDetailedAdapter(
        { id: "task-3", tabId: "tab-1", vendor: "claude", worktreePath: "/worktrees/story" },
        "possibly written",
      ),
    ).rejects.toThrow("transport lost after write")
    expect(mocks.close).toHaveBeenCalledOnce()
  })

  it("a routine's prompt left typed in the input box is not reported as a missing session, which would retry it", async () => {
    mocks.listSessions.mockResolvedValueOnce([{ key: "task-3::tab-1", alive: true, pid: 4242 } as never])
    mocks.deliver.mockRejectedValueOnce(Object.assign(new Error("Enter failed"), { code: "TYPED_NOT_SENT" }))
    await expect(
      deliverPromptToLiveEngineDetailedAdapter(
        { id: "task-3", vendor: "claude", worktreePath: "/worktrees/story" },
        "daily report please",
      ),
    ).rejects.toThrow("Enter failed")
  })

  it("a queued prompt is not pushed into a bot that is asking or working", async () => {
    vi.stubEnv("ROVE_HOME_DIR", mkdtempSync(join(tmpdir(), "rove-queue-adapter-")))
    const path = headlessLivePath("task-3", "tab-1")
    mkdirSync(dirname(path), { recursive: true })
    const target = { id: "task-3", tabId: "tab-1", vendor: "claude" as const, worktreePath: "/w", once: "queue-q-1-0" }
    const hand = (live: object) => {
      writeFileSync(path, JSON.stringify({ pid: process.pid, engine: "claude", working: false, ask: null, ...live }))
      return deliverPromptToLiveEngineTabDetailedAdapter(target, "next")
    }
    await expect(hand({ working: true })).resolves.toEqual({ outcome: "busy" })
    await expect(hand({ ask: { id: "a" } })).resolves.toEqual({ outcome: "awaiting-permission" })
    await expect(hand({ took: [{ id: "queue-q-1-0" }] })).resolves.toEqual({ outcome: "delivered", tabId: "tab-1" })
    expect(mocks.deliver).not.toHaveBeenCalled()
    vi.unstubAllEnvs()
  })
})
