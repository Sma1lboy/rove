import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  connectIfRunning: vi.fn(),
  request: vi.fn(),
  close: vi.fn(),
  roveModEnabled: vi.fn(() => false),
  adapter: {
    supportsHooks: vi.fn(() => true),
    supportsWorktreeSync: vi.fn(() => true),
    activityDetailFromPayload: vi.fn(() => undefined as unknown),
    sessionFromPayload: vi.fn(() => undefined as unknown),
    isUnattendedSession: vi.fn(() => false),
    globalSettingsPath: vi.fn((): string | null => "/fake/.claude/settings.json"),
    cwdFromPayload: vi.fn((): string | undefined => undefined),
    installActivityHooks: vi.fn(),
    removeActivityHooks: vi.fn(),
    removeWorktreeWatchHook: vi.fn(),
    removeWorktreeSyncHook: vi.fn(),
  },
}))

vi.mock("@sma1lboy/rove-daemon/client/daemon-process.ts", () => ({
  connectIfRunning: mocks.connectIfRunning,
}))

vi.mock("@sma1lboy/rove-core/engine/hooks/hook-adapter.ts", () => ({
  createEngineHookAdapter: vi.fn((vendor: string) => ({ ...mocks.adapter, vendor })),
  activityHookAdapters: vi.fn(() =>
    HOOK_VENDORS.map((vendor) => ({
      ...mocks.adapter,
      vendor,
      ...(vendor === "codex" ? { turnContext: (text: string) => `<${text}>` } : {}),
      ...(vendor === "claude" ? { externallyManagedHooks: async () => (mocks.roveModEnabled() ? {} : undefined) } : {}),
    })),
  ),
}))

const HOOK_VENDORS = ["claude", "codex", "kimi", "pi", "omp", "cursor"]

import { ensureGlobalRoveHooks, runHookSubcommand } from "@sma1lboy/rove-api/cli/hook-cmd.ts"
import { hookReport } from "@sma1lboy/rove-core/engine/hooks/hook-report.ts"
import { getPersistedString, setPersistedString } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { HookSpool, hookSpoolDir } from "@sma1lboy/rove-daemon/daemon/activity/hook-spool.ts"

let home: string
let originalHome: string | undefined

function stubStdin(payload: unknown): void {
  vi.stubGlobal("Bun", { stdin: { text: () => Promise.resolve(JSON.stringify(payload)) } })
}

beforeEach(() => {
  originalHome = process.env.ROVE_HOME_DIR
  home = mkdtempSync(join(tmpdir(), "rove-hook-"))
  process.env.ROVE_HOME_DIR = home

  vi.stubEnv("ROVE_TASK_ID", undefined)
  vi.stubEnv("ROVE_TAB_ID", undefined)

  mocks.connectIfRunning.mockReset().mockResolvedValue({ request: mocks.request, close: mocks.close })
  mocks.request.mockReset().mockResolvedValue({})
  mocks.close.mockReset()
  mocks.roveModEnabled.mockClear().mockReturnValue(false)
  mocks.adapter.supportsHooks.mockClear().mockReturnValue(true)
  mocks.adapter.supportsWorktreeSync.mockClear().mockReturnValue(true)
  mocks.adapter.activityDetailFromPayload.mockClear().mockReturnValue(undefined)
  mocks.adapter.sessionFromPayload.mockClear().mockReturnValue(undefined)
  mocks.adapter.isUnattendedSession = vi.fn(() => false)
  mocks.adapter.globalSettingsPath.mockClear().mockReturnValue("/fake/.claude/settings.json")
  mocks.adapter.installActivityHooks.mockClear()
  mocks.adapter.cwdFromPayload.mockReset().mockReturnValue(undefined)
  mocks.adapter.removeActivityHooks.mockClear()
  mocks.adapter.removeWorktreeWatchHook.mockReset()
  mocks.adapter.removeWorktreeSyncHook.mockClear()
  stubStdin({})
})

afterEach(() => {
  if (originalHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = originalHome
  rmSync(home, { recursive: true, force: true })
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("runHookSubcommand — activity verbs", () => {
  it("drops an unknown verb without dialing the daemon", async () => {
    await runHookSubcommand(["not-a-kind"])
    expect(mocks.connectIfRunning).not.toHaveBeenCalled()
  })

  it("reports the payload cwd for a known verb and closes the socket", async () => {
    stubStdin({ cwd: "/some/task/worktree" })
    await runHookSubcommand(["turn-complete"])
    expect(mocks.request).toHaveBeenCalledWith("engine.reportEvent", {
      cwd: "/some/task/worktree",
      kind: "turn-complete",
    })
    expect(mocks.close).toHaveBeenCalledTimes(1)
  })

  it("reports the inherited ROVE_TASK_ID/ROVE_TAB_ID env as exact identity", async () => {
    vi.stubEnv("ROVE_TASK_ID", "t7")
    vi.stubEnv("ROVE_TAB_ID", "tab-2")
    stubStdin({ cwd: "/some/task/worktree" })
    await runHookSubcommand(["awaiting-input"])
    expect(mocks.request).toHaveBeenCalledWith("engine.reportEvent", {
      taskId: "t7",
      tabId: "tab-2",
      kind: "awaiting-input",
    })
    vi.unstubAllEnvs()
  })

  it("prints what changed in followed documents as context, only for an engine that reads it and only at a turn's start", async () => {
    vi.stubEnv("ROVE_TASK_ID", "t7")
    vi.stubEnv("ROVE_TAB_ID", "tab-2")
    const out = vi.spyOn(process.stdout, "write").mockReturnValue(true)
    mocks.request.mockImplementation(async (name: string) => (name === "doc.notice" ? { text: "plan.md changed" } : {}))
    await runHookSubcommand(["turn-start", "--engine", "codex"])
    expect(mocks.request).toHaveBeenLastCalledWith("doc.notice", { taskId: "t7", tabId: "tab-2" })
    expect(out.mock.calls).toEqual([["<plan.md changed>"]])
    out.mockClear()
    await runHookSubcommand(["turn-start", "--engine", "kimi"])
    await runHookSubcommand(["turn-complete", "--engine", "codex"])
    mocks.request.mockImplementation(async (name: string) => (name === "doc.notice" ? { text: null } : {}))
    await runHookSubcommand(["turn-start", "--engine", "codex"])
    expect(out).not.toHaveBeenCalled()
    out.mockRestore()
  })

  it("an explicit --task-id still beats the env identity (tabId rides along)", async () => {
    vi.stubEnv("ROVE_TASK_ID", "t7")
    vi.stubEnv("ROVE_TAB_ID", "tab-2")
    stubStdin({ cwd: "/ignored" })
    await runHookSubcommand(["turn-start", "--task-id", "flag-wins"])
    expect(mocks.request).toHaveBeenCalledWith("engine.reportEvent", {
      taskId: "flag-wins",
      tabId: "tab-2",
      kind: "turn-start",
    })
    vi.unstubAllEnvs()
  })

  it("drops an unattended session's event instead of billing it to the inherited tab", async () => {
    mocks.adapter.isUnattendedSession.mockReturnValue(true)
    vi.stubEnv("ROVE_TASK_ID", "t7")
    vi.stubEnv("ROVE_TAB_ID", "tab-2")
    stubStdin({ cwd: "/some/task/worktree" })
    await runHookSubcommand(["turn-complete"])
    expect(mocks.connectIfRunning).not.toHaveBeenCalled()
  })

  it("drops it on the cwd path too, not just the inherited env identity", async () => {
    mocks.adapter.isUnattendedSession.mockReturnValue(true)
    stubStdin({ cwd: "/some/task/worktree" })
    await runHookSubcommand(["turn-complete"])
    expect(mocks.connectIfRunning).not.toHaveBeenCalled()
  })

  it("still reports an unattended session that was explicitly wired with --task-id", async () => {
    mocks.adapter.isUnattendedSession.mockReturnValue(true)
    stubStdin({ cwd: "/ignored" })
    await runHookSubcommand(["turn-complete", "--task-id", "wired"])
    expect(mocks.request).toHaveBeenCalledWith("engine.reportEvent", { taskId: "wired", kind: "turn-complete" })
  })

  it("keeps reporting for an engine whose adapter has no attendance signal", async () => {
    Reflect.deleteProperty(mocks.adapter, "isUnattendedSession")
    stubStdin({ cwd: "/some/task/worktree" })
    await runHookSubcommand(["turn-complete"])
    expect(mocks.request).toHaveBeenCalledWith("engine.reportEvent", {
      cwd: "/some/task/worktree",
      kind: "turn-complete",
    })
  })

  it("attaches the adapter's normalized detail when one is produced", async () => {
    mocks.adapter.activityDetailFromPayload.mockReturnValue({ failureClass: "rate-limit" })
    await runHookSubcommand(["turn-failed"])
    expect(mocks.request).toHaveBeenCalledWith(
      "engine.reportEvent",
      expect.objectContaining({ kind: "turn-failed", detail: { failureClass: "rate-limit" } }),
    )
  })

  it("forwards the adapter's session identity on the RPC", async () => {
    mocks.adapter.sessionFromPayload.mockReturnValue({ sessionId: "sess-9", transcriptPath: "/tmp/sess-9.jsonl" })
    stubStdin({ cwd: "/some/task/worktree", session_id: "sess-9" })
    await runHookSubcommand(["turn-complete"])
    expect(mocks.request).toHaveBeenCalledWith(
      "engine.reportEvent",
      expect.objectContaining({ kind: "turn-complete", sessionId: "sess-9", transcriptPath: "/tmp/sess-9.jsonl" }),
    )
  })

  it("merges --payload over the stdin payload and feeds it to the adapter", async () => {
    stubStdin({ cwd: "/from/stdin", keep: "me" })
    await runHookSubcommand([
      "turn-failed",
      "--engine",
      "omp",
      "--payload",
      JSON.stringify({ cwd: "/from/flag", error_message: "429 Too Many Requests" }),
    ])
    expect(mocks.adapter.activityDetailFromPayload).toHaveBeenCalledWith("turn-failed", {
      cwd: "/from/flag",
      keep: "me",
      error_message: "429 Too Many Requests",
    })
    expect(mocks.request).toHaveBeenCalledWith(
      "engine.reportEvent",
      expect.objectContaining({ cwd: "/from/flag", kind: "turn-failed", engine: "omp" }),
    )
  })

  it("asks the adapter for the cwd when the payload does not spell one", async () => {
    mocks.adapter.cwdFromPayload.mockReturnValue("/repo/worktrees/lion")
    stubStdin({ session_id: "s1", workspace_roots: ["/repo/worktrees/lion"] })
    await runHookSubcommand(["session-start", "--engine", "cursor"])
    expect(mocks.request).toHaveBeenCalledWith(
      "engine.reportEvent",
      expect.objectContaining({ cwd: "/repo/worktrees/lion", kind: "session-start", engine: "cursor" }),
    )
  })

  it("prefers the payload's own cwd over the adapter's answer", async () => {
    mocks.adapter.cwdFromPayload.mockReturnValue("/from/adapter")
    stubStdin({ cwd: "/from/payload" })
    await runHookSubcommand(["turn-start", "--engine", "cursor"])
    expect(mocks.request).toHaveBeenCalledWith("engine.reportEvent", expect.objectContaining({ cwd: "/from/payload" }))
  })

  it("drops the event silently when no daemon is running and no session is named (never spawns one)", async () => {
    mocks.connectIfRunning.mockResolvedValue(null)
    await runHookSubcommand(["turn-complete"])
    expect(mocks.request).not.toHaveBeenCalled()
    expect(existsSync(hookSpoolDir(home))).toBe(false)
  })

  it("keeps a session's event for the next daemon when none is running", async () => {
    mocks.connectIfRunning.mockResolvedValue(null)
    vi.stubEnv("ROVE_TASK_ID", "T1")
    stubStdin({ cwd: "/w" })
    const before = Date.now() - process.uptime() * 1000
    await runHookSubcommand(["turn-complete", "--engine", "claude"])
    const got: { report: unknown; at: number }[] = []
    const spool = new HookSpool(home)
    await spool.start(async (record, at) => got.push({ report: hookReport(record), at }), "/d.sock")
    await spool.stop()
    expect(got).toEqual([{ report: { taskId: "T1", kind: "turn-complete", engine: "claude" }, at: expect.any(Number) }])
    expect(Math.abs((got[0]?.at ?? 0) - before)).toBeLessThan(1_000)
  })

  it("treats malformed stdin JSON as an empty payload (cwd falls back to the process)", async () => {
    vi.stubGlobal("Bun", { stdin: { text: () => Promise.resolve("{not json") } })
    await runHookSubcommand(["turn-complete"])
    expect(mocks.request).toHaveBeenCalledWith("engine.reportEvent", { cwd: process.cwd(), kind: "turn-complete" })
  })

  it("swallows a daemon connect failure — a hook must never fail the engine", async () => {
    mocks.connectIfRunning.mockRejectedValue(new Error("socket exploded"))
    await expect(runHookSubcommand(["turn-complete"])).resolves.toBeUndefined()
  })
})

describe("rove hook setup (deprecated cleanup)", () => {
  it("removes the old WorktreeCreate hook from the global settings and persists sync=off", async () => {
    const outSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true)
    await runHookSubcommand(["setup"])
    expect(mocks.adapter.removeWorktreeSyncHook).toHaveBeenCalledWith("/fake/.claude/settings.json")
    expect(getPersistedString("externalWorktreeSync")).toBe("off")
    expect(outSpy.mock.calls.join("")).toContain("deprecated")
    outSpy.mockRestore()
  })

  it("also cleans the repo-scoped path the legacy `repo:<path>` setting pointed at", async () => {
    const outSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true)
    setPersistedString("externalWorktreeSync", "repo:/proj/app")
    await runHookSubcommand(["setup"])
    expect(mocks.adapter.removeWorktreeSyncHook).toHaveBeenCalledWith(resolve("/proj/app", ".claude", "settings.json"))
    expect(mocks.adapter.removeWorktreeSyncHook).toHaveBeenCalledWith("/fake/.claude/settings.json")
    expect(getPersistedString("externalWorktreeSync")).toBe("off")
    outSpy.mockRestore()
  })
})

describe("ensureGlobalRoveHooks (default-ON global install)", () => {
  it("installs activity hooks into each engine's own settings file, then cleans the removed WorktreeCreate hook", async () => {
    await ensureGlobalRoveHooks()
    expect(mocks.adapter.installActivityHooks).toHaveBeenCalledWith("/fake/.claude/settings.json", {
      toolEvents: false,
    })
    expect(mocks.adapter.removeWorktreeWatchHook).toHaveBeenCalledWith("/fake/.claude/settings.json")
    expect(mocks.adapter.removeWorktreeSyncHook).toHaveBeenCalledWith("/fake/.claude/settings.json")
    expect(getPersistedString("externalWorktreeSync")).toBe("off")
  })

  it("never throws when the watch-hook uninstall fails on a fresh install", async () => {
    mocks.adapter.removeWorktreeWatchHook.mockRejectedValue(new Error("ENOENT"))
    await expect(ensureGlobalRoveHooks()).resolves.toEqual([])
  })

  it("plugin mode skips the claude settings install but keeps other engines", async () => {
    mocks.roveModEnabled.mockReturnValue(true)
    await ensureGlobalRoveHooks()
    const installedVendors = mocks.adapter.installActivityHooks.mock.contexts.map(
      (ctx) => (ctx as { vendor: string }).vendor,
    )
    expect(installedVendors).not.toContain("claude")
    expect(installedVendors.length).toBeGreaterThan(0)
  })
})

describe("runHookSubcommand cleanup (mod migration path)", () => {
  it("removes the claude settings-managed hooks and only those", async () => {
    const outSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true)
    await runHookSubcommand(["cleanup"])
    expect(mocks.adapter.removeActivityHooks).toHaveBeenCalledWith("/fake/.claude/settings.json")
    expect(mocks.adapter.removeWorktreeWatchHook).toHaveBeenCalledWith("/fake/.claude/settings.json")
    expect(mocks.adapter.removeActivityHooks).toHaveBeenCalledTimes(1)
    const cleanedVendors = mocks.adapter.removeActivityHooks.mock.contexts.map(
      (ctx) => (ctx as { vendor: string }).vendor,
    )
    expect(cleanedVendors).toEqual(["claude"])
    outSpy.mockRestore()
  })
})
