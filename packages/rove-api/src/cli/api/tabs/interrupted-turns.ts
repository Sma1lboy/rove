import { type DaemonRpc, taskRows } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { CONTINUE_NOTE, attentionInboxItemKey } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { AttentionInboxItem, TurnInterruption } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { AT_MENU } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { ObservedLanguage } from "@sma1lboy/rove-daemon/prompts/observed-language.ts"
import { mapConcurrent } from "../handlers/batch-helpers.ts"
import { daemonOf, promptTargetOf, taskToActOn } from "../handlers/handler-helpers.ts"
import { F } from "../verbs/flags.ts"
import { ApiError, type VerbContext, type VerbSpec } from "../verbs/types.ts"
import { ptyScopeOf } from "./pty-scope.ts"

const RESUME_CONCURRENCY = 3

interface CutOff extends TurnInterruption {
  readonly key: string
  readonly at: number
  readonly taskId: string
  readonly tabId: string
}

interface ResumeResult {
  readonly taskId: string
  readonly tabId: string
  readonly status: "resumed" | "already-resuming" | "failed"
  readonly error?: string
  readonly code?: string
  readonly failure?: unknown
}

export function interruptedContinuePrompt(language: ObservedLanguage | undefined): string {
  const said =
    language === "zh"
      ? "上一轮在完成前被意外中断。先检查工作区现状，再从中断的地方继续。推送、部署、发消息这类操作，重复之前先查一下是不是已经做过。"
      : "The previous turn was cut off before it finished. Check the current state of the workspace, then continue from where it stopped. Before you repeat a push, a deploy or a message, check whether it already happened."
  return `${CONTINUE_NOTE} ${said}`
}

async function cutOffTurns(daemon: DaemonRpc): Promise<CutOff[]> {
  const { items } = await daemon.request<{ items: AttentionInboxItem[] }>("attention.list")
  const cutOff = items.filter((item) => item.detail?.interrupted)
  if (cutOff.length === 0) return []
  const tasks = await taskRows(daemon, ["id", "archived"])
  const open = new Set(tasks.flatMap((task) => (task.archived ? [] : [task.id])))
  return cutOff.flatMap((item) => {
    const cut = item.detail?.interrupted
    if (!cut || !item.taskId || !item.tabId || !open.has(item.taskId)) return []
    return [{ ...cut, key: attentionInboxItemKey(item), at: item.at, taskId: item.taskId, tabId: item.tabId }]
  })
}

async function targetsOf(ctx: VerbContext, verb: string): Promise<CutOff[]> {
  const taskId = ctx.args.str("task-id")
  const tabId = ctx.args.str("tab")
  const all = ctx.args.bool("all") ?? false
  if (all && (taskId !== undefined || tabId !== undefined))
    throw new ApiError("pass --task-id [--tab] or --all, not both", "BAD_FLAG")
  if (taskId === undefined && !all) throw new ApiError(`${verb} needs --task-id ID or --all`, "MISSING_TARGET")
  const found = await cutOffTurns(daemonOf(ctx))
  if (all) return found
  const mine = found.filter((cut) => cut.taskId === taskId && (tabId === undefined || cut.tabId === tabId))
  if (mine.length > 0) return mine
  throw new ApiError(`task ${taskId}${tabId ? ` tab ${tabId}` : ""} has no interrupted turn`, "NOT_INTERRUPTED", {
    taskId,
    hint: "it may have been continued or dismissed already; `interrupted-list` shows what is left",
    nextCommandArgs: ["api", "interrupted-list"],
  })
}

async function reviveAndSend(ctx: VerbContext, { taskId, tabId, needs }: CutOff): Promise<void> {
  const daemon = daemonOf(ctx)
  const task = await taskToActOn(daemon, taskId)
  const cwd = taskCwd(task)
  if (!cwd) throw new ApiError(`task ${taskId} has no worktree yet`, "NO_WORKTREE")
  const { tabs } = await ctx.runtime.taskTabs(taskId, taskEngineArgv(task), await ptyScopeOf(daemon, task))
  const row = tabs.find((tab) => tab.id === tabId)
  await ctx.runtime.reviveTab(daemon, promptTargetOf(task, { worktreePath: cwd }), tabId, cwd, {
    replaceExited: row?.alive === true && row.engineAlive === false,
    awaitInput: true,
    heldBefore: needs !== undefined,
    requireResume: true,
  })
  const { runVerb } = await import("../runtime/invoke.ts")
  await runVerb(
    "send",
    {
      params: { "task-id": taskId, tab: tabId, plain: true, prompt: interruptedContinuePrompt(task.observedLanguage) },
    },
    { client: ctx.client, runtime: ctx.runtime, caller: ctx.caller },
  )
}

async function resumeOne(ctx: VerbContext, cut: CutOff): Promise<ResumeResult> {
  const daemon = daemonOf(ctx)
  const { key, at, taskId, tabId } = cut
  const mark = async (action: "resume" | "resumeFailed" | "handle", needs?: string, error?: string) =>
    (
      await daemon.request<{ updated: boolean }>("attention.update", {
        key,
        at,
        action,
        ...(needs === undefined ? {} : { needs }),
        ...(error ? { error } : {}),
      })
    ).updated
  try {
    if (!(await mark("resume"))) return { taskId, tabId, status: "already-resuming" }
  } catch (err) {
    return { taskId, tabId, status: "failed", error: errorMessage(err) }
  }
  try {
    await reviveAndSend(ctx, cut)
  } catch (err) {
    const needs = err instanceof ApiError && err.code === AT_MENU ? String(err.data?.needs ?? "") : undefined
    await mark("resumeFailed", needs, needs === undefined ? errorMessage(err) : undefined).catch(() => {})
    return {
      taskId,
      tabId,
      status: "failed",
      error: errorMessage(err),
      ...(err instanceof ApiError ? { code: err.code } : {}),
      ...(err instanceof ApiError && err.data?.failure ? { failure: err.data.failure } : {}),
    }
  }
  await mark("handle").catch(() => {})
  return { taskId, tabId, status: "resumed" }
}

const TARGET_FLAGS = [
  F.taskId(false),
  {
    name: "tab",
    type: "string",
    placeholder: "TAB",
    description: "Only this tab of --task-id (e.g. tab-3). Without it, every interrupted tab of the task.",
  },
  {
    name: "all",
    type: "bool",
    description: "Every interrupted turn on this machine. Mutually exclusive with --task-id.",
  },
] as const satisfies VerbSpec["flags"]

export const INTERRUPTED_LIST_VERB: VerbSpec = {
  name: "interrupted-list",
  brief: "List turns that a crash or restart cut off.",
  group: "drive",
  summary:
    "List the turns that were cut off before they finished because the engine died or the machine or Rove's terminal host went down. A turn the user stopped, a clean quit, an archived or deleted task and a daemon restart that left the terminals running are not listed. Returns { count, interrupted }; each entry has taskId, tabId, reason (engine_exit, restart, or limit: the session waited for its usage limit and Rove could not continue it), startedAt, stoppedAt (for a restart, the last time the session was seen working) resumingAt while a continue is in progress, needs when the last continue was held back because the engine was at a menu or not ready (the highlighted option, or empty), autoAt when Rove will continue it by itself at that time, stays when it will not (asking: the session was waiting for an answer; again: it was cut off within ten minutes of being continued; storm: the third outage within half an hour), and error with the reason the last continue failed.",
  flags: [],
  async handler(ctx) {
    const interrupted = (await cutOffTurns(daemonOf(ctx))).map(({ key: _key, at: _at, ...cut }) => cut)
    return { count: interrupted.length, interrupted }
  },
}

export const INTERRUPTED_RESUME_VERB: VerbSpec = {
  name: "interrupted-resume",
  brief: "Reopen interrupted sessions and tell each engine to continue.",
  group: "drive",
  summary:
    "Continue turns that a crash or restart cut off: reopen each tab with its own conversation, then send one continue message. Rove does this by itself ten seconds after the cut, three sessions at a time, unless `sessions.autoContinue` is off; a tab whose conversation cannot be reopened gets no message. Each turn is claimed first, so two callers at once send it a single message; the loser gets status already-resuming. A session showing a login, trust, update or approval menu is not typed into: it fails with AWAITING_PERMISSION, and the others go on. A failed continue stays in `interrupted-list` and can be retried. Returns { count, resumed, failures, results }; each result has taskId, tabId and status resumed, already-resuming or failed (with .error and .code). --task-id with nothing interrupted fails with NOT_INTERRUPTED; --all with none returns count 0.",
  flags: TARGET_FLAGS,
  async handler(ctx) {
    const targets = await targetsOf(ctx, "interrupted-resume")
    const results = await mapConcurrent(targets, RESUME_CONCURRENCY, (cut) => resumeOne(ctx, cut))
    const count = (status: ResumeResult["status"]) => results.filter((r) => r.status === status).length
    return { count: results.length, resumed: count("resumed"), failures: count("failed"), results }
  },
}

export const INTERRUPTED_DISMISS_VERB: VerbSpec = {
  name: "interrupted-dismiss",
  brief: "Clear interrupted turns without continuing them.",
  group: "drive",
  summary:
    "Clear the interrupted mark from turns that should not be continued. The session, its conversation and its files are untouched. Returns { dismissed }. --task-id with nothing interrupted fails with NOT_INTERRUPTED.",
  flags: TARGET_FLAGS,
  async handler(ctx) {
    const targets = await targetsOf(ctx, "interrupted-dismiss")
    const done = await Promise.all(
      targets.map(({ key, at }) =>
        daemonOf(ctx).request<{ updated: boolean }>("attention.update", { key, at, action: "handle" }),
      ),
    )
    return { dismissed: done.filter((r) => r.updated).length }
  },
}
