import {
  ClaudeHookAdapter,
  buildClaudeHooks,
  mergeActivityHooks,
  mergeWorktreeSyncHook,
  removeWorktreeWatchHook,
} from "@sma1lboy/rove-core/engine/adapters/claude-code-local/hook-adapter.ts"
import { describe, expect, it } from "vitest"
import { hookLine } from "./hook-line.ts"

describe("buildClaudeHooks", () => {
  const hooks = buildClaudeHooks(["rove"]) as Record<string, Array<{ matcher?: string; hooks: { command: string }[] }>>

  it("points each hook at `rove hook <verb>` with NO task id (bare argv — one command in sh, cmd and PowerShell)", () => {
    expect(hooks.Stop[0].hooks[0].command).toContain("hook turn-complete")
    expect(hooks.Stop[0].hooks[0].command).not.toContain("'")
    expect(hooks.Stop[0].hooks[0].command).not.toContain("--task-id")
    expect(hooks.StopFailure[0].hooks[0].command).toContain("hook turn-failed")
    expect(hooks.SessionStart[0].hooks[0].command).toContain("hook session-start")
  })

  it("scopes the Notification hook to permission prompts + question dialogs", () => {
    expect(hooks.Notification.map((g) => g.matcher)).toEqual(["permission_prompt", "elicitation_dialog"])
    expect(hooks.Notification.map((g) => g.hooks[0].command)).toEqual([
      expect.stringContaining("hook awaiting-input"),
      expect.stringContaining("hook awaiting-input"),
    ])
  })
})

describe("activityDetailFromPayload", () => {
  const adapter = new ClaudeHookAdapter()

  it("classifies awaiting-input by the Notification payload's notification_type", () => {
    expect(adapter.activityDetailFromPayload("awaiting-input", { notification_type: "permission_prompt" })).toEqual({
      waiting: "permission",
    })
    expect(adapter.activityDetailFromPayload("awaiting-input", { notification_type: "elicitation_dialog" })).toEqual({
      waiting: "input",
    })
  })
})

describe("sessionFromPayload", () => {
  const adapter = new ClaudeHookAdapter()

  it("extracts session_id + transcript_path", () => {
    expect(
      adapter.sessionFromPayload({ session_id: "abc-123", transcript_path: "/tmp/abc-123.jsonl", cwd: "/wt" }),
    ).toEqual({ sessionId: "abc-123", transcriptPath: "/tmp/abc-123.jsonl" })
  })

  it("omits transcriptPath when absent, and returns undefined without a session_id", () => {
    expect(adapter.sessionFromPayload({ session_id: "abc" })).toEqual({ sessionId: "abc" })
    expect(adapter.sessionFromPayload({})).toBeUndefined()
    expect(adapter.sessionFromPayload({ session_id: 42 })).toBeUndefined()
    expect(adapter.sessionFromPayload({ session_id: "" })).toBeUndefined()
    expect(adapter.sessionFromPayload({ session_id: "abc", transcript_path: 7 })).toEqual({ sessionId: "abc" })
  })
})

interface SettingsShape extends Record<string, unknown> {
  hooks?: { Stop?: unknown[]; PostToolUse?: unknown; WorktreeCreate?: unknown[] }
  model?: string
}

describe("mergeActivityHooks (global, cwd-based)", () => {
  it("adds rove's events, preserving the user's other hooks + keys", () => {
    const userSettings = {
      hooks: {
        Stop: [{ hooks: [{ type: "command", command: "user-old-stop" }] }],
        PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "user-formatter" }] }],
      },
      model: "opus",
    }
    const out = mergeActivityHooks(userSettings, true, ["rove"]) as SettingsShape
    expect(out.model).toBe("opus")
    expect((out.hooks?.PostToolUse as unknown[])[0]).toEqual(userSettings.hooks.PostToolUse[0])
    expect(JSON.stringify(out.hooks?.PostToolUse)).toContain("tool-post")
    expect(JSON.stringify(out.hooks?.Stop)).toContain("turn-complete")
    expect(JSON.stringify(out.hooks?.Stop)).toContain("user-old-stop")
    expect(out.hooks?.Stop).toHaveLength(2)
  })

  it("is idempotent — re-install replaces only rove's own entry, no duplicates", () => {
    const once = mergeActivityHooks({}, true, ["rove"])
    const twice = mergeActivityHooks(once, true, ["rove"]) as SettingsShape
    expect(twice.hooks?.Stop).toHaveLength(1)
  })

  it("replaces LEGACY unquoted `rove hook <verb>` entries too, keeping user hooks", () => {
    const legacy = {
      hooks: {
        Stop: [
          { hooks: [{ type: "command", command: "rove hook turn-complete" }] },
          { hooks: [{ type: "command", command: "user-old-stop" }] },
        ],
        Notification: [
          { matcher: "permission_prompt", hooks: [{ type: "command", command: "rove hook awaiting-input" }] },
        ],
      },
    }
    const out = mergeActivityHooks(legacy, true, ["rove"]) as SettingsShape
    expect(out.hooks?.Stop).toHaveLength(2)
    expect(JSON.stringify(out.hooks?.Stop)).toContain("user-old-stop")
    expect(JSON.stringify(out.hooks?.Stop)).toContain(JSON.stringify(hookLine("rove hook turn-complete")))
    const notification = (out.hooks as Record<string, { matcher?: string }[] | undefined>).Notification
    expect(notification?.map((g) => g.matcher)).toEqual(["permission_prompt", "elicitation_dialog"])
    expect(JSON.stringify(out.hooks).split(JSON.stringify(hookLine("rove hook awaiting-input"))).length).toBe(3)
  })

  it("removes rove's hooks while keeping the user's same-event hooks", () => {
    const userSettings = {
      hooks: { Stop: [{ hooks: [{ type: "command", command: "user-old-stop" }] }] },
    }
    const added = mergeActivityHooks(userSettings, true, ["rove"]) as SettingsShape
    expect(added.hooks?.Stop).toHaveLength(2)
    const removed = mergeActivityHooks(added, false, ["rove"]) as SettingsShape
    expect(removed.hooks?.Stop).toHaveLength(1)
    expect(JSON.stringify(removed.hooks?.Stop)).toContain("user-old-stop")
  })

  it("drops the empty hooks key entirely when only rove's hooks existed", () => {
    const added = mergeActivityHooks({}, true, ["rove"])
    const removed = mergeActivityHooks(added, false, ["rove"]) as SettingsShape
    expect(removed.hooks).toBeUndefined()
  })
})

describe("mergeWorktreeSyncHook (external worktree sync)", () => {
  it("adds a WorktreeCreate hook, preserving the user's other hooks", () => {
    const userSettings = {
      hooks: { PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "fmt" }] }] },
      model: "opus",
    }
    const out = mergeWorktreeSyncHook(userSettings, "rove hook worktree-created") as SettingsShape
    expect(out.model).toBe("opus")
    expect(out.hooks?.PostToolUse).toEqual(userSettings.hooks.PostToolUse)
    expect(JSON.stringify(out.hooks?.WorktreeCreate)).toContain("worktree-created")
  })

  it("is idempotent — re-install replaces rove's own entry, no duplicates", () => {
    const once = mergeWorktreeSyncHook({}, "rove hook worktree-created")
    const twice = mergeWorktreeSyncHook(once, "rove hook worktree-created")
    expect((twice as SettingsShape).hooks?.WorktreeCreate).toHaveLength(1)
  })

  it("removes rove's hook (command=null) while keeping the user's WorktreeCreate hooks", () => {
    const withUser = {
      hooks: { WorktreeCreate: [{ hooks: [{ type: "command", command: "user-wt-hook" }] }] },
    }
    const added = mergeWorktreeSyncHook(withUser, "rove hook worktree-created")
    expect((added as SettingsShape).hooks?.WorktreeCreate).toHaveLength(2)
    const removed = mergeWorktreeSyncHook(added, null) as SettingsShape
    expect(removed.hooks?.WorktreeCreate).toHaveLength(1)
    expect(JSON.stringify(removed.hooks?.WorktreeCreate)).toContain("user-wt-hook")
  })

  it("activity + worktree-sync hooks coexist in one settings file", () => {
    const withActivity = mergeActivityHooks({}, true, ["rove"])
    const both = mergeWorktreeSyncHook(withActivity, "rove hook worktree-created") as SettingsShape
    expect(both.hooks?.Stop).toHaveLength(1)
    expect(both.hooks?.WorktreeCreate).toHaveLength(1)
    const noSync = mergeWorktreeSyncHook(both, null) as SettingsShape
    expect(noSync.hooks?.Stop).toHaveLength(1)
    expect(noSync.hooks?.WorktreeCreate).toBeUndefined()
  })
})

describe("removeWorktreeWatchHook (PostToolUse observer)", () => {
  const REGISTERED = {
    matcher: "Bash",
    hooks: [{ type: "command", command: "'rove' 'hook' 'worktree-created'" }],
  }

  it("removes the hook from an already-registered user's settings", () => {
    const out = removeWorktreeWatchHook({ hooks: { PostToolUse: [REGISTERED] } }) as SettingsShape
    expect(out.hooks).toBeUndefined()
  })

  it("is a no-op on a fresh install (no hooks at all)", () => {
    expect(removeWorktreeWatchHook({})).toEqual({})
    expect(removeWorktreeWatchHook({ model: "opus" })).toEqual({ model: "opus" })
  })

  it("leaves OTHER tools' PostToolUse hooks and unrelated keys alone", () => {
    const handEdited = {
      hooks: {
        PostToolUse: [
          { matcher: "Bash", hooks: [{ type: "command", command: "agent-deck hook post-bash" }] },
          REGISTERED,
          { matcher: "Edit", hooks: [{ type: "command", command: "user-fmt" }] },
        ],
        Stop: [{ hooks: [{ type: "command", command: "claude-pool notify" }] }],
      },
      model: "opus",
    }
    const out = removeWorktreeWatchHook(handEdited) as SettingsShape
    expect(out.model).toBe("opus")
    expect(out.hooks?.Stop).toHaveLength(1)
    const post = out.hooks?.PostToolUse as unknown[]
    expect(post).toHaveLength(2)
    const json = JSON.stringify(post)
    expect(json).toContain("agent-deck")
    expect(json).toContain("user-fmt")
    expect(json).not.toContain("worktree-created")
  })

  it("also matches the legacy unquoted install form", () => {
    const legacy = {
      hooks: {
        PostToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "rove hook worktree-created" }] }],
      },
    }
    expect(removeWorktreeWatchHook(legacy)).toEqual({})
  })

  it("keeps rove's own activity hooks — only the watch group goes", () => {
    const withActivity = mergeActivityHooks({}, true, ["rove"]) as SettingsShape
    const both = { ...withActivity, hooks: { ...withActivity.hooks, PostToolUse: [REGISTERED] } }
    const out = removeWorktreeWatchHook(both) as SettingsShape
    expect(out.hooks?.Stop).toHaveLength(1)
    expect(out.hooks?.PostToolUse).toBeUndefined()
  })
})

describe("ClaudeHookAdapter.isUnattendedSession", () => {
  const adapter = new ClaudeHookAdapter()

  it("calls a headless session unattended", () => {
    expect(adapter.isUnattendedSession({ CLAUDE_CODE_SESSION_ATTENDED: "0" })).toBe(true)
  })

  it("keeps reporting when the engine stamps nothing", () => {
    expect(adapter.isUnattendedSession({})).toBe(false)
  })

  it("does not mistake a child-process marker for an unattended session", () => {
    expect(adapter.isUnattendedSession({ CLAUDE_CODE_CHILD_SESSION: "1", CLAUDE_CODE_SESSION_ATTENDED: "1" })).toBe(
      false,
    )
  })
})
