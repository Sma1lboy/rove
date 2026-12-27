import { serializeProcRows, unreadableRow } from "@sma1lboy/rove-core/engine/session/process-rows.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  resolveMainRepoRoot: vi.fn(),
  getPersistedString: vi.fn(),
  readWorktreeChanges: vi.fn(),
  submitFeedback: vi.fn(),
  interactiveEngineCommand: vi.fn(),
  withClaudeSessionId: vi.fn((argv: readonly string[]) => ({ argv, sessionId: null })),
  ensurePtyHost: vi.fn(),
  deliverHostedPrompt: vi.fn(),
  closePtyHost: vi.fn(),
  buildEngineSessionLaunch: vi.fn(),
  openPtyHost: vi.fn(),
  listSessions: vi.fn(),
  findEngineKey: vi.fn(),
  taskKeys: vi.fn(),
  killTaskSessions: vi.fn(),
  readTabsSnapshot: vi.fn(),
  publishCliTabSnapshot: vi.fn(),
  psSnapshot: vi.fn(),
}))

vi.mock("@sma1lboy/rove-core/engine/session/foreground.ts", async (original) => ({
  ...(await original<object>()),
  psSnapshot: mocks.psSnapshot,
}))

vi.mock("@sma1lboy/rove-core/state/repos/repos.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sma1lboy/rove-core/state/repos/repos.ts")>()
  return {
    ...actual,
    resolveMainRepoRoot: mocks.resolveMainRepoRoot,
    getPersistedString: mocks.getPersistedString,
  }
})

vi.mock("@sma1lboy/rove-client/worktree/worktree-changes.ts", () => ({
  readWorktreeChanges: mocks.readWorktreeChanges,
}))

vi.mock("@sma1lboy/rove-core/lib/node/feedback.ts", () => ({
  DEFAULT_FEEDBACK_KIND: "bug",
  FEEDBACK_KINDS: ["bug", "idea", "question"],
  isFeedbackKind: (value: string) => ["bug", "idea", "question"].includes(value),
  submitFeedback: mocks.submitFeedback,
}))

vi.mock("@sma1lboy/rove-core/engine/session/interactive-command.ts", () => ({
  interactiveEngineCommand: mocks.interactiveEngineCommand,
  withClaudeSessionId: mocks.withClaudeSessionId,
}))

vi.mock("@sma1lboy/rove-core/engine/session/session-launch.ts", () => ({
  buildEngineSessionLaunch: mocks.buildEngineSessionLaunch,
}))

vi.mock("@sma1lboy/rove-core/tabs/tab-snapshot.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sma1lboy/rove-core/tabs/tab-snapshot.ts")>()
  return {
    ...actual,
    readTabsSnapshot: mocks.readTabsSnapshot,
    publishCliTabSnapshot: mocks.publishCliTabSnapshot,
  }
})

vi.mock("@sma1lboy/rove-api/cli/api/tabs/pty-delivery.ts", () => ({
  openPtyHost: mocks.openPtyHost,
  ensurePtyHost: mocks.ensurePtyHost,
  deliverHostedPrompt: mocks.deliverHostedPrompt,
  listSessions: mocks.listSessions,
  listSessionsOrNull: mocks.listSessions,
  findEngineKey: mocks.findEngineKey,
  taskKeys: mocks.taskKeys,
  killTaskSessions: mocks.killTaskSessions,
  deliverToKey: vi.fn(async () => false),
}))

vi.mock("@sma1lboy/rove-core/engine/session/hosted-session-host.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sma1lboy/rove-core/engine/session/hosted-session-host.ts")>()),
  openHostedSessionHost: mocks.openPtyHost,
  listHostedSessionsOrNull: mocks.listSessions,
}))

import { defaultApiRuntime, deliverPrompt, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { resetVerifiedSelfSession } from "@sma1lboy/rove-api/cli/api/runtime/dispatcher.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"

beforeEach(() => {
  mocks.resolveMainRepoRoot.mockReset().mockResolvedValue("/repo/main")
  mocks.getPersistedString.mockReset().mockReturnValue(undefined)
  mocks.readWorktreeChanges.mockReset().mockResolvedValue({ added: 3, deleted: 1 })
  mocks.submitFeedback.mockReset().mockReturnValue({ filed: true, url: "https://github.com/d/1", number: 1 })
  mocks.interactiveEngineCommand.mockReset().mockReturnValue(["claude", "--continue"])
  mocks.closePtyHost.mockReset()
  mocks.ensurePtyHost.mockReset().mockResolvedValue({ rpc: { request: vi.fn() }, close: mocks.closePtyHost })
  mocks.buildEngineSessionLaunch.mockReset().mockReturnValue({
    key: "t1::tab-1",
    command: ["/bin/zsh", "-ilc", "claude --continue 'go'"],
  })
  mocks.deliverHostedPrompt.mockReset().mockResolvedValue({
    session: "t1::tab-1",
    pane: "t1::tab-1",
    started: true,
    engineReady: true,
    delivered: true,
  })
  mocks.openPtyHost.mockReset().mockResolvedValue({ rpc: { request: vi.fn() }, close: mocks.closePtyHost })
  mocks.listSessions.mockReset().mockResolvedValue([{ key: "t1::tab-1", alive: true }])
  mocks.findEngineKey.mockReset().mockReturnValue("t1::tab-1")
  mocks.taskKeys.mockReset().mockReturnValue(["t1::tab-1", "t1::tab-2"])
  mocks.killTaskSessions.mockReset().mockResolvedValue(undefined)
  mocks.readTabsSnapshot.mockReset().mockReturnValue(undefined)
  mocks.publishCliTabSnapshot.mockReset()
})

afterEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  resetVerifiedSelfSession()
})

describe("defaultApiRuntime", () => {
  it("isTaskRunning is true on a live canonical tab-1 even without a snapshot", async () => {
    await expect(defaultApiRuntime.isTaskRunning("t1")).resolves.toBe(true)
  })

  it("isTaskRunning is true when only a LATER engine tab is alive", async () => {
    mocks.listSessions.mockResolvedValue([
      { key: "t1::tab-1", alive: false },
      { key: "t1::tab-2", alive: true },
    ])
    mocks.readTabsSnapshot.mockReturnValue({
      tabs: [{ kind: "engine", id: "tab-2", title: null, ordinal: 2 }],
      activeId: "tab-2",
      nextOrdinal: 3,
    })
    await expect(defaultApiRuntime.isTaskRunning("t1")).resolves.toBe(true)
  })

  it("isTaskRunning is null — not false — when the PTY host cannot be reached", async () => {
    mocks.openPtyHost.mockResolvedValueOnce(null)
    await expect(defaultApiRuntime.isTaskRunning("t1")).resolves.toBeNull()
  })

  it("taskTabs joins the persisted snapshot with per-tab session liveness", async () => {
    mocks.listSessions.mockResolvedValue([
      { key: "t1::tab-1", alive: false },
      { key: "t1::tab-2", alive: true },
    ])
    mocks.readTabsSnapshot.mockReturnValue({
      tabs: [
        { kind: "engine", id: "tab-1", title: null, ordinal: 1, lastTitle: "boot" },
        { kind: "engine", id: "tab-2", title: null, ordinal: 2, liveVendor: "claude" },
      ],
      activeId: "tab-2",
      nextOrdinal: 3,
    })
    const { tabs, running } = await defaultApiRuntime.taskTabs("t1")
    expect(running).toBe(true)
    expect(tabs).toEqual([
      {
        id: "tab-1",
        kind: "engine",
        title: null,
        vendor: null,
        liveVendor: null,
        lastTitle: "boot",
        liveTitle: null,
        autoTitle: null,
        alive: false,
        engineAlive: false,
        exit: null,
      },
      {
        id: "tab-2",
        kind: "engine",
        title: null,
        vendor: null,
        liveVendor: "claude",
        lastTitle: null,
        liveTitle: null,
        autoTitle: null,
        alive: true,
        engineAlive: null,
        exit: null,
      },
    ])
  })

  it("taskTabs says unknown for the one tab it cannot look into, and still reads the tab beside it", async () => {
    mocks.listSessions.mockResolvedValue([
      { key: "t1::tab-1", alive: true, pid: 10 },
      { key: "t1::tab-2", alive: true, pid: 20 },
      { key: "t1::tab-3", alive: true, pid: 30 },
    ])
    mocks.readTabsSnapshot.mockReturnValue({
      tabs: ["tab-1", "tab-2", "tab-3"].map((id, i) => ({ kind: "engine", id, title: null, ordinal: i + 1 })),
      activeId: "tab-1",
      nextOrdinal: 4,
    })
    mocks.psSnapshot.mockResolvedValueOnce(
      serializeProcRows([
        { pid: 10, ppid: 1, args: "bash.exe" },
        { pid: 20, ppid: 1, args: "bash.exe" },
        { pid: 21, ppid: 20, args: "claude.exe" },
        { pid: 30, ppid: 1, args: "bash.exe" },
        unreadableRow([10]),
      ]),
    )
    const { tabs, running } = await defaultApiRuntime.taskTabs("t1")
    expect(tabs.map((tab) => tab.engineAlive)).toEqual([null, true, false])
    expect(running).toBe(true)
  })

  it("defaultVendor resolves last-active → global default, blank/unset → undefined", async () => {
    mocks.getPersistedString.mockReturnValue("codex")
    await expect(defaultApiRuntime.defaultVendor()).resolves.toBe("codex")
    expect(mocks.getPersistedString).toHaveBeenCalledWith("lastActiveVendor")

    mocks.getPersistedString.mockReturnValue("   ")
    await expect(defaultApiRuntime.defaultVendor()).resolves.toBeUndefined()

    mocks.getPersistedString.mockReturnValue(undefined)
    await expect(defaultApiRuntime.defaultVendor()).resolves.toBeUndefined()
  })

  it("tearDownSession kills every hosted task key, honouring the alias scope, and closes the probe client", async () => {
    const scope = { spare: ["t1::tab-2"], also: [] }
    await defaultApiRuntime.tearDownSession("t1", scope)
    expect(mocks.taskKeys).toHaveBeenCalledWith(expect.any(Array), "t1", scope)
    expect(mocks.killTaskSessions).toHaveBeenCalledWith(expect.anything(), ["t1::tab-1", "t1::tab-2"])
    expect(mocks.closePtyHost).toHaveBeenCalledOnce()
  })

  it("tearDownSession swallows PTY failures — the RPC already committed", async () => {
    mocks.killTaskSessions.mockRejectedValue(new Error("host closed"))
    await expect(defaultApiRuntime.tearDownSession("t1")).resolves.toBeUndefined()
  })
})

describe("realPromptDeliveryOps (deliverPrompt with the default ops)", () => {
  const client: DaemonRpc = {
    request: async (name: string) => {
      if (name === "task.list") return { tasks: [{ id: "kid", ptyAlias: { taskId: "t1", tabId: "tab-3" } }] } as never
      throw new Error("no RPC expected — the target already has a worktree")
    },
    subscribe: async () => ({}),
    onChannel: () => () => {},
  }

  it("builds and starts a fresh hosted session through the shared launch spec", async () => {
    const result = await deliverPrompt(
      client,
      {
        id: "t1",
        kind: "task",
        worktreePath: "/wt/t1",
        vendor: "claude",
        modelEffort: "high",
        repo: "/repo/x",
      },
      "go",
    )
    expect(mocks.ensurePtyHost).toHaveBeenCalledOnce()
    expect(mocks.interactiveEngineCommand).toHaveBeenCalledWith("claude", "high", undefined)
    expect(mocks.buildEngineSessionLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        task: { id: "t1", kind: "task", vendor: "claude", repo: "/repo/x" },
        worktreePath: "/wt/t1",
        argv: ["claude", "--continue"],
        promptIntent: { kind: "explicit", prompt: "go" },
      }),
    )
    expect(mocks.deliverHostedPrompt).toHaveBeenCalledWith(
      expect.anything(),
      { id: "t1", vendor: "claude", engineBin: "claude", scope: { claimed: ["t1::tab-3"] } },
      "/wt/t1",
      "go",
      expect.objectContaining({ key: "t1::tab-1" }),
      expect.objectContaining({ retryArgs: ["api", "send", "--task-id", "t1", "--plain", "--prompt", "go"] }),
    )
    expect(mocks.closePtyHost).toHaveBeenCalledOnce()
    expect(result).toEqual({
      session: "t1::tab-1",
      pane: "t1::tab-1",
      started: true,
      engineReady: true,
      delivered: true,
    })
  })

  it("maps PTY RPC failures to SESSION_FAILED and always closes the client", async () => {
    mocks.deliverHostedPrompt.mockRejectedValue(new Error("socket closed"))

    await expect(
      deliverPrompt(client, { id: "t1", worktreePath: "/wt/t1", vendor: "claude" }, "go"),
    ).rejects.toMatchObject({ code: "SESSION_FAILED" })
    expect(mocks.closePtyHost).toHaveBeenCalledOnce()
  })
})

describe("feedback verb", () => {
  it("submits title/body/kind through the gh seam and returns the flat result", async () => {
    const result = await invokeVerb("feedback", ["--title", "Love it", "--body", "Details", "--kind", "idea"], {
      client: null,
    })
    expect(mocks.submitFeedback).toHaveBeenCalledWith({ title: "Love it", body: "Details", kind: "idea" })
    expect(result).toEqual({ ok: true, filed: true, url: "https://github.com/d/1", number: 1 })
  })

  it("defaults the kind to bug and rejects an unknown one", async () => {
    await invokeVerb("feedback", ["--title", "T", "--body", "B"], { client: null })
    expect(mocks.submitFeedback).toHaveBeenLastCalledWith({ title: "T", body: "B", kind: "bug" })
    await expect(
      invokeVerb("feedback", ["--title", "T", "--body", "B", "--kind", "rant"], { client: null }),
    ).rejects.toThrow("--kind must be one of")
  })
})
