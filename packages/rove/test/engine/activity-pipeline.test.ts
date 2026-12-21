import type { TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import {
  ClaudeHookAdapter,
  claudeVerbForHookEvent,
} from "@sma1lboy/rove-core/engine/adapters/claude-code-local/hook-adapter.ts"
import { isEngineActivityKind } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { tabStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { describe, expect, it } from "vitest"
import { buildSidebarRowView } from "../../src/tui/panes/sidebar/row-view.ts"

function task(): Task {
  return {
    id: toTaskId("task-1"),
    title: "fix sidebar",
    repo: "/repo/rove",
    branch: "feature/sidebar",
    worktreePath: "/repo/rove/worktrees/sidebar",
    kind: "task",
    status: "backlog",

    pinned: false,
    vendor: "claude",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  } as Task
}

function rowAfterClaudeHook(event: string, payload: Record<string, unknown>, opts: { autoResumes?: boolean } = {}) {
  const verb = claudeVerbForHookEvent(event)
  if (!verb) throw new Error(`rove installs no hook for Claude event ${event}`)
  expect(isEngineActivityKind(verb)).toBe(true)
  const detail = new ClaudeHookAdapter().activityDetailFromPayload(verb, payload)
  const bus = new DaemonEventBus()
  const registry = new DaemonActivityRegistry(bus, 60_000, () => 42)
  try {
    if (verb !== "turn-start" && verb !== "session-start") registry.report("task-1", "turn-start")
    registry.report("task-1", verb, detail)
    const published = registry.replaySnapshot().find((p) => p.taskId === "task-1" && !p.tabId)
    const activity: TaskEngineState | undefined = published
      ? { state: published.state, detail: published.detail, at: published.at }
      : undefined
    const status = activity
      ? tabStatus({
          activity: { state: activity.state, at: activity.at },
          ...(activity.state === "turn_complete" ? { pending: { state: "turn_complete", at: activity.at } } : {}),
          ...(opts.autoResumes ? { autoResumes: true } : {}),
          viewed: false,
        })
      : undefined
    return {
      ...buildSidebarRowView({
        task: task(),
        status,
        spinnerFrame: 0,
        subtitleBudget: 80,
        truncateBranch: (b) => b,
      }),
      status,
    }
  } finally {
    registry.close()
  }
}

describe("activity pipeline — vendor hook payload to sidebar badge", () => {
  it("turn running: UserPromptSubmit spins the row", () => {
    const row = rowAfterClaudeHook("UserPromptSubmit", { cwd: "/repo/rove/worktrees/sidebar" })
    expect(row.loading).toBe(true)
    expect(row.stateGlyph).toBe(row.spinnerFrames[0])
    expect(row.tone).toBe("primary")
    expect(row.subtitleText).toBe("feature/sidebar")
  })

  it("turn done: Stop shows the unseen-completion dot", () => {
    const row = rowAfterClaudeHook("Stop", { cwd: "/repo/rove/worktrees/sidebar" })
    expect(row.loading).toBe(false)
    expect(row.stateGlyph).toBe("●")
    expect(row.tone).toBe("primary")
  })

  it("turn failed (rate limit): StopFailure error_type=rate_limit shows error when unscheduled and paused when auto-resuming", () => {
    const unscheduled = rowAfterClaudeHook("StopFailure", { error_type: "rate_limit" })
    expect(unscheduled.loading).toBe(false)
    expect(unscheduled.status?.reason).toBe("rate_limited")
    expect(unscheduled.stateGlyph).toBe("!")
    expect(unscheduled.tone).toBe("error")
    expect(unscheduled.subtitleText).toBe("feature/sidebar")

    const resuming = rowAfterClaudeHook("StopFailure", { error_type: "rate_limit" }, { autoResumes: true })
    expect(resuming.loading).toBe(false)
    expect(resuming.status?.reason).toBe("rate_limited")
    expect(resuming.stateGlyph).toBe("◷")
    expect(resuming.tone).toBe("textMuted")
    expect(resuming.subtitleText).toBe("feature/sidebar")
  })

  it("turn failed (rate limit): the `error` field Claude Code 2.1 sends is read as a quota wall too", () => {
    const unscheduled = rowAfterClaudeHook("StopFailure", { error: "rate_limit" })
    expect(unscheduled.status?.reason).toBe("rate_limited")
    expect(unscheduled.tone).toBe("error")

    const resuming = rowAfterClaudeHook("StopFailure", { error: "rate_limit" }, { autoResumes: true })
    expect(resuming.stateGlyph).toBe("◷")
    expect(resuming.tone).toBe("textMuted")
  })

  it("turn failed (other): unknown error_type shows the attention badge", () => {
    const row = rowAfterClaudeHook("StopFailure", { error_type: "hook_crashed" })
    expect(row.loading).toBe(false)
    expect(row.stateGlyph).toBe("!")
    expect(row.tone).toBe("error")
    expect(row.subtitleText).toBe("feature/sidebar")
  })

  it("question dialog: AskUserQuestion shows `?`, not the `!` of a failure", () => {
    const row = rowAfterClaudeHook("Notification", { notification_type: "elicitation_dialog" })
    expect(row.loading).toBe(false)
    expect(row.stateGlyph).toBe("?")
  })

  it("waiting on permission: the Notification permission hook shows the attention badge", () => {
    const row = rowAfterClaudeHook("Notification", {
      message: "Claude needs your permission to use Bash",
    })
    expect(row.loading).toBe(false)
    expect(row.stateGlyph).toBe("?")
    expect(row.tone).toBe("warning")
    expect(row.subtitleText).toBe("feature/sidebar")
  })

  it("session end: the row returns to neutral runtime chrome", () => {
    const row = rowAfterClaudeHook("SessionEnd", { cwd: "/repo/rove/worktrees/sidebar" })
    expect(row.loading).toBe(false)
    expect(row.stateGlyph).toBe("○")
    expect(row.tone).toBe("textMuted")
    expect(row.subtitleText).toBe("feature/sidebar")
  })
})
