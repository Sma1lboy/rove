import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  CodexHookAdapter,
  ROVE_CODEX_HOOK_EVENTS,
} from "@sma1lboy/rove-core/engine/adapters/codex-local/hook-adapter.ts"
import { hookReport } from "@sma1lboy/rove-core/engine/hooks/hook-report.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@sma1lboy/rove-core/lib/node/process/invocation.ts", () => ({
  roveCliInvocation: () => ["rove"],
  roveHookInvocation: () => ["rove"],
}))

describe("CodexHookAdapter", () => {
  const adapter = new CodexHookAdapter()

  it("calls a codex started from another engine's tool call unattended", () => {
    expect(adapter.isUnattendedSession({ CODEX_THREAD_ID: "parent-thread" })).toBe(true)
    expect(adapter.isUnattendedSession({ CLAUDECODE: "1" })).toBe(true)
    expect(adapter.isUnattendedSession({ CODEX_THREAD_ID: "", CLAUDECODE: "" })).toBe(false)
  })

  it("leaves out Codex's own background sessions, which tidy its memories", () => {
    vi.stubEnv("CODEX_HOME", "/home/x/.codex")
    const report = (cwd: string, transcript_path: string | null) =>
      hookReport({
        args: ["turn-start", "--engine", "codex"],
        cwd: "/wt",
        env: { ROVE_TASK_ID: "t1", ROVE_TAB_ID: "tab-1" },
        stdin: JSON.stringify({ hook_event_name: "UserPromptSubmit", session_id: "s1", cwd, transcript_path }),
      })
    expect(report("/wt", null)).toMatchObject({ taskId: "t1", sessionId: "s1" })
    expect(report("/home/x/.codex/memories", null)).toBeUndefined()
    vi.unstubAllEnvs()
  })

  it("extracts session identity from a Stop payload", () => {
    expect(
      adapter.sessionFromPayload({
        hook_event_name: "Stop",
        session_id: "01a060d6-aae5-7c90-91c0-d5f81da8f343",
        transcript_path: "/Users/x/.codex/sessions/2026/09/01/rollout-x.jsonl",
        model: "gpt-5.6-luna",
      }),
    ).toEqual({
      sessionId: "01a060d6-aae5-7c90-91c0-d5f81da8f343",
      transcriptPath: "/Users/x/.codex/sessions/2026/09/01/rollout-x.jsonl",
    })
  })

  it("tolerates the schema's nullable transcript_path and an absent session", () => {
    expect(adapter.sessionFromPayload({ session_id: "s1", transcript_path: null })).toEqual({ sessionId: "s1" })
    expect(adapter.sessionFromPayload({ transcript_path: "/t.jsonl" })).toBeUndefined()
  })

  it("never owns an event Codex has no clean signal for", () => {
    const unsafe = ["StopFailure", "PostToolUseFailure", "Notification", "PermissionRequest", "TurnFailed"]
    expect(ROVE_CODEX_HOOK_EVENTS.filter((event) => unsafe.includes(event))).toEqual([])
  })
})

describe("CodexHookAdapter install/remove roundtrip (real file)", () => {
  let dir: string
  let file: string
  const adapter = new CodexHookAdapter()

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "rove-codex-hooks-"))
    file = join(dir, "hooks.json")
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  async function readHooks(): Promise<Record<string, unknown>> {
    return JSON.parse(await readFile(file, "utf8")).hooks
  }

  it("creates a missing settings file", async () => {
    await adapter.installActivityHooks(file)

    const hooks = await readHooks()
    expect(hooks.SessionStart).toBeDefined()
    expect(hooks.UserPromptSubmit).toBeDefined()
    expect(hooks.Stop).toBeDefined()
  })

  it("leaves a malformed settings file untouched", async () => {
    const malformed = '{"model":"gpt-5",'
    await writeFile(file, malformed)

    await adapter.installActivityHooks(file)
    await adapter.removeWorktreeWatchHook(file)

    expect(await readFile(file, "utf8")).toBe(malformed)
  })

  it("installs the session, turn, compaction and subagent events, preserving the user's hooks", async () => {
    await writeFile(file, JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "user-stop" }] }] } }))

    await adapter.installActivityHooks(file)

    const hooks = await readHooks()
    expect(hooks.SessionStart).toBeDefined()
    expect(hooks.UserPromptSubmit).toBeDefined()
    expect(hooks.Stop).toBeDefined()
    expect(JSON.stringify(hooks.SessionEnd)).toContain("session-end")
    expect(JSON.stringify(hooks.SubagentStart)).toContain("subagent-start")
    expect(JSON.stringify(hooks.SubagentStop)).toContain("subagent-stop")
    expect(hooks.StopFailure).toBeUndefined()
    expect(hooks.Notification).toBeUndefined()
    expect(hooks.PermissionRequest).toBeUndefined()
    expect(JSON.stringify(hooks.Stop)).toContain("turn-complete")
    expect(JSON.stringify(hooks.Stop)).toContain("user-stop")
    expect(hooks.PostToolUse).toBeUndefined()
  })

  it("a hook the person approved in Codex keeps its exact line, a first install is quiet without rove", async () => {
    const stop = async () => JSON.stringify((await readHooks()).Stop)
    await adapter.installActivityHooks(file)
    expect(await stop()).toContain("|| exit 0; ")
    await adapter.installActivityHooks(file)
    expect(await stop()).toContain("|| exit 0; ")

    const approved = "rove hook turn-complete --engine codex --hook-version 1"
    await writeFile(file, JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: approved }] }] } }))
    await adapter.installActivityHooks(file)
    expect((await readHooks()).Stop).toEqual([{ hooks: [{ type: "command", command: approved }] }])
    expect(JSON.stringify(await readHooks())).not.toContain("exit 0")
  })

  it("removal strips rove's hooks but keeps the user's", async () => {
    await writeFile(file, JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "user-stop" }] }] } }))
    await adapter.installActivityHooks(file)

    await adapter.removeActivityHooks(file)

    const hooks = await readHooks()
    expect(JSON.stringify(hooks.Stop)).toContain("user-stop")
    expect(JSON.stringify(hooks.Stop)).not.toContain("turn-complete")
    expect(hooks.SessionStart).toBeUndefined()
  })

  it("uninstalls an already-registered watch hook, sparing another tool's entry", async () => {
    await writeFile(
      file,
      JSON.stringify({
        hooks: {
          PostToolUse: [
            { matcher: "Bash", hooks: [{ type: "command", command: "'rove' 'hook' 'worktree-created'" }] },
            { matcher: "Bash", hooks: [{ type: "command", command: "other-tool post-bash" }] },
          ],
        },
        model: "gpt-5",
      }),
    )

    await adapter.removeWorktreeWatchHook(file)

    const after = await readFile(file, "utf8")
    expect(after).not.toContain("worktree-created")
    expect(after).toContain("other-tool post-bash")
    expect(after).toContain("gpt-5")

    await adapter.removeWorktreeWatchHook(file)
    expect(await readFile(file, "utf8")).toBe(after)
  })
})
