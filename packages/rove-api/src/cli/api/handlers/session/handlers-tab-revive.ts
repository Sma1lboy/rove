import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { hostedKeyFor } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import { ptyScopeOf } from "../../tabs/pty-scope.ts"
import { F } from "../../verbs/flags.ts"
import { ApiError, type VerbSpec } from "../../verbs/types.ts"
import { daemonOf, promptTargetOf, taskToActOn } from "../handler-helpers.ts"

export const TAB_REVIVE_VERB: VerbSpec = {
  name: "tab-revive",
  brief: "Reopen one Terminal Tab's session when no process runs in it.",
  group: "drive",
  summary:
    "Reopen one Terminal Tab's own session when no PTY runs in it: a dead or freeze-restored tab, or one whose key the PTY host lost (a host restart that dropped its freeze records). A running tab is left alone (`revived: false, alive: true`). With --restart-exited, an engine tab whose session is alive but whose engine has exited (get-task .tabs[].engineAlive false: only the fallback shell is left) is closed and relaunched like a dead one; an engine still running, or a shell tab, is still left alone. An engine tab resumes its persisted conversation (`resumed: true`, said once the engine shows its input box or has stayed up for five seconds; one that exits first is SESSION_FAILED with what it printed) or, with none recorded, starts a fresh one with no first message (an engine that takes no session id at launch, such as codex, antigravity or cursor, first resumes the newest conversation it saved for the worktree, unless another session shares that directory) — the task's original prompt is never replayed; it respects engine.maxLiveSessions. A shell or command tab runs its recorded command in the task's worktree. Refused: a tab id the task does not hold (TAB_NOT_FOUND), a split leaf (`tab-split --action reset` is its reopen), viewport or preview tabs (TAB_NOT_REVIVABLE), and any tab of an archived task (TASK_ARCHIVED). A task on another registered machine runs there, like every verb. Returns { taskId, tabId, revived, resumed, sessionId? }.",
  flags: [
    F.taskId(true),
    {
      name: "tab",
      type: "string",
      required: true,
      placeholder: "TAB",
      description: "Exact Terminal Tab id from get-task .tabs[].id (for example tab-2).",
    },
    {
      name: "restart-exited",
      type: "bool",
      placeholder: "BOOL",
      description:
        "Also relaunch a tab whose engine exited inside a still-running session (keepAlive's fallback shell); without it that tab counts as running.",
    },
  ],
  handler: async (ctx) => {
    const daemon = daemonOf(ctx)
    const taskId = ctx.args.require("task-id")
    const tabId = ctx.args.require("tab")
    if (tabId.includes("::")) {
      const [tab, ...leaf] = tabId.split("::")
      throw new ApiError(`${tabId} is a split pane, not a tab`, "BAD_FLAG", {
        taskId,
        hint: "reopen a split pane with `tab-split --action reset`",
        nextCommandArgs: [
          "api",
          "tab-split",
          "--task-id",
          taskId,
          "--tab",
          tab,
          "--action",
          "reset",
          "--leaf",
          leaf.join("::"),
        ],
      })
    }
    const task = await taskToActOn(daemon, taskId)
    const scope = await ptyScopeOf(daemon, task)
    if (hostedKeyFor(taskId, tabId, scope) === null) {
      throw new ApiError(`tab ${tabId} on task ${taskId} belongs to a child task's conversation`, "TAB_NOT_FOUND", {
        taskId,
        tabId,
        hint: "address the child itself with its own --task-id (`list` shows the lineage)",
        nextCommandArgs: ["api", "get-task", "--task-id", taskId],
      })
    }
    const alias = scope.alias
    if (alias?.tabId === tabId) {
      throw new ApiError(`tab ${tabId} of task ${taskId} runs under task ${alias.taskId}`, "TAB_NOT_REVIVABLE", {
        taskId,
        tabId,
        hint: "revive it under the task that hosts the session",
        nextCommandArgs: ["api", "tab-revive", "--task-id", alias.taskId, "--tab", alias.tabId],
      })
    }
    const worktree = taskCwd(task)
    if (!worktree) throw new ApiError(`task ${taskId} has no worktree yet`, "NO_WORKTREE")
    const exited =
      ctx.args.bool("restart-exited") === true &&
      (await ctx.runtime.taskTabs(taskId, taskEngineArgv(task), scope)).tabs.some(
        (t) => t.id === tabId && t.kind === "engine" && t.alive === true && t.engineAlive === false,
      )
    const revived = await ctx.runtime.reviveTab(
      daemon,
      promptTargetOf(task, { worktreePath: worktree }),
      tabId,
      worktree,
      { replaceExited: exited, ...(ctx.caller.cli ? { confirmResume: true } : {}) },
    )
    return { ok: true, taskId, tabId, ...revived }
  },
}
