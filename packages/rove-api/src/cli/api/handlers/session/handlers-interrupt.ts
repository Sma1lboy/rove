import { taskRows } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { getCapabilities } from "@sma1lboy/rove-core/engine/core/engine-spec.ts"
import { openHostedSessionHost, writeHosted } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { findHostedEngineKey, listHostedSessions } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { enginePresence } from "@sma1lboy/rove-core/engine/session/session-engine-presence.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { ENGINE_NOT_RUNNING } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type AliasRef, hostedKeyFor, ptyScopeFor } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import { readActivityRegistry } from "../../tabs/activity-view.ts"
import { ptyScopeOf } from "../../tabs/pty-scope.ts"
import { F } from "../../verbs/flags.ts"
import { ApiError, type VerbContext, type VerbSpec } from "../../verbs/types.ts"
import { DEFAULT_BATCH_CONCURRENCY, mapConcurrent, parseTaskIds } from "../batch-helpers.ts"
import { daemonOf } from "../handler-helpers.ts"

interface InterruptTask {
  readonly id: string
  readonly vendor?: string
  readonly command?: string
  readonly ptyAlias?: AliasRef
}

export function interruptSequenceFor(task: InterruptTask): string {
  const vendor = task.vendor as VendorId | undefined
  const sequence = vendor
    ? (getCapabilities(vendor) ?? getCapabilities(sessionProtocol(vendor)))?.interruptSequence
    : undefined
  if (sequence) return sequence
  throw new ApiError(`engine ${vendor ?? "(unknown)"} has not declared how it is interrupted`, "UNSUPPORTED", {
    taskId: task.id,
    ...(vendor ? { vendor } : {}),
    hint: "only engines that declare an interrupt sequence can be interrupted — stop this one by hand in its tab, or close the tab with `tab-close`",
    nextCommandArgs: ["api", "get-task", "--task-id", task.id],
  })
}

async function interruptTask(ctx: VerbContext): Promise<unknown> {
  const taskId = ctx.args.str("task-id")
  const taskIdsFlag = ctx.args.str("task-ids")
  const groupId = ctx.args.str("group")
  const all = ctx.args.bool("all") ?? false
  const tabFlag = ctx.args.str("tab")
  const targets = [taskId !== undefined, taskIdsFlag !== undefined, groupId !== undefined, all].filter(Boolean).length
  if (targets > 1) throw new ApiError("pass one of --task-id, --task-ids, --group or --all", "BAD_FLAG")
  if (targets === 0) {
    throw new ApiError("interrupt needs --task-id ID, --task-ids id1,id2, --group GROUPID or --all", "MISSING_TARGET")
  }
  if (taskId !== undefined) return interruptOne(ctx, taskId, tabFlag)
  if (tabFlag) throw new ApiError("--tab names one task's tab; it only goes with --task-id", "BAD_FLAG")
  return interruptMany(ctx, groupId, taskIdsFlag !== undefined ? parseTaskIds(taskIdsFlag) : undefined)
}

async function interruptMany(
  ctx: VerbContext,
  groupId: string | undefined,
  explicitIds: readonly string[] | undefined,
): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const tasks = await taskRows(daemon, ["id", "groupId", "ptyAlias"])
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const memberIds =
    explicitIds !== undefined
      ? explicitIds
      : (groupId === undefined ? tasks : tasks.filter((t) => t.groupId === groupId)).map((t) => t.id)
  if (groupId !== undefined && memberIds.length === 0) {
    throw new ApiError(`no tasks in group ${groupId}`, "TASK_NOT_FOUND", {
      hint: "the groupId is the one `add --count` returned; any surviving sibling's `.groupId` in `list` recovers it",
      nextCommandArgs: ["api", "list"],
    })
  }
  const activity = await readActivityRegistry(daemon)
  if (!activity) {
    throw new ApiError("could not read engine activity, so which tasks are running is unknown", "BAD_DAEMON", {
      hint: "interrupt the tasks one at a time with --task-id",
      nextCommandArgs: ["api", "inspect"],
    })
  }
  const perMember = await mapConcurrent(memberIds, DEFAULT_BATCH_CONCURRENCY, async (memberId) => {
    if (!byId.has(memberId)) {
      return [
        {
          taskId: memberId,
          status: "failed" as const,
          error: `task not found: ${memberId}`,
          code: "TASK_NOT_FOUND",
        },
      ]
    }
    const scope = ptyScopeFor(tasks, memberId)
    const runningTabs = Object.entries(activity.tabs[memberId] ?? {}).filter(
      ([tabId, entry]) => entry.state === "running" && hostedKeyFor(memberId, tabId, scope) !== null,
    )
    if (runningTabs.length === 0) {
      return [{ taskId: memberId, status: "skipped" as const, state: activity.tasks[memberId]?.state ?? null }]
    }
    const entries: unknown[] = []
    for (const [tabId] of runningTabs) {
      try {
        entries.push({ ...(await interruptOne(ctx, memberId, tabId)), status: "interrupted" as const })
      } catch (err) {
        entries.push({
          taskId: memberId,
          tabId,
          status: "failed" as const,
          error: errorMessage(err),
          ...(err instanceof ApiError ? { code: err.code } : {}),
        })
      }
    }
    return entries
  })
  const results = perMember.flat()
  const count = (status: string) => results.filter((r) => (r as { status: string }).status === status).length
  return {
    ...(groupId !== undefined ? { groupId } : {}),
    count: memberIds.length,
    interrupted: count("interrupted"),
    failures: count("failed"),
    results,
  }
}

export async function interruptOne(ctx: VerbContext, taskId: string, tabFlag: string | undefined) {
  const { task } = await daemonOf(ctx).request<{ task: InterruptTask }>("task.get", { taskId })
  const sequence = interruptSequenceFor({ ...task, id: taskId })

  const host = await openHostedSessionHost()
  if (!host) {
    throw new ApiError(`no pty host to reach task ${taskId}`, "NO_ENGINE_TAB", {
      taskId,
      hint: "nothing is hosting this task's engine — `pty-list` says whether a host is up at all",
      nextCommandArgs: ["api", "pty-list"],
    })
  }
  try {
    const sessions = await listHostedSessions(host.rpc)
    const scope = await ptyScopeOf(daemonOf(ctx), task)
    const key = tabFlag
      ? hostedKeyFor(taskId, tabFlag, scope)
      : findHostedEngineKey(sessions, taskId, taskEngineArgv(task)[0], scope)
    const live = sessions.find((session) => session.key === key && session.alive)
    if (live?.pid && (await enginePresence(live.pid, taskEngineArgv(task))).kind === "none") {
      const tabId = live.key.split("::")[1] ?? "tab-1"
      throw new ApiError(
        `nothing to stop: Rove sees no engine running in ${tabId} of task ${taskId}, so no key was pressed`,
        ENGINE_NOT_RUNNING,
        {
          taskId,
          tabId,
          hint: "the engine has exited and only its shell is left; `tab-revive --restart-exited` starts it again",
          nextCommandArgs: ["api", "get-task", "--task-id", taskId],
        },
      )
    }
    if (!key || !live || (await writeHosted(host.rpc, key, sequence)) === false) {
      throw new ApiError(
        tabFlag ? `task ${taskId} has no live tab ${tabFlag}` : `task ${taskId} has no live engine tab to interrupt`,
        tabFlag ? "TAB_NOT_FOUND" : "NO_ENGINE_TAB",
        {
          taskId,
          ...(tabFlag ? { tabId: tabFlag } : {}),
          hint: "`get-task` lists the live tabs in .tabs[]",
          nextCommandArgs: ["api", "get-task", "--task-id", taskId],
        },
      )
    }
    const tabId = key.split("::")[1] ?? "tab-1"
    await daemonOf(ctx)
      .request("engine.reportEvent", { source: "stop", taskId, tabId })
      .catch(() => {})
    return {
      ok: true,
      taskId,
      tabId,
      vendor: task.vendor,
      interrupted: true,
      bytes: Buffer.byteLength(sequence, "utf8"),
    }
  } finally {
    host.close()
  }
}

export const INTERRUPT_VERB: VerbSpec = {
  name: "interrupt",
  brief: "Stop the turn a task's engine is running; the session and worktree survive.",
  group: "drive",
  summary:
    "Stop the turn a task's engine is currently running — the headless twin of pressing the engine's own interrupt key. Writes the ENGINE-declared interrupt bytes to its pty; the session, its conversation and its worktree all survive, which is what separates this from `tab-close` and `delete`. Use it when a worker runs away: `send` cannot reach it (a busy engine's composer is not quiet), and until now the only levers left destroyed something. Engines that have not declared an interrupt sequence (every `generic` protocol engine) are refused with UNSUPPORTED rather than guessed at — Esc and ctrl-C mean opposite things across engines. A tab whose engine has exited to its shell is refused with ENGINE_NOT_RUNNING. Returns { taskId, tabId, vendor, interrupted, bytes }; `interrupted` reports the WRITE, so read `collect`'s .activity.state for the effect. Pass --task-ids a,b,c, --group (one fan-out round) or --all (every task on this machine) instead of --task-id to stop many concurrently: only tabs whose own activity is `running` are written to, and the reply is { groupId?, count, interrupted, failures, results } with one entry per attempted tab, or a skipped entry for a member with no known running tabs. count counts members; interrupted and failures count tabs. Entries have status interrupted, skipped (with its .state) or failed (with .error/.code).",
  flags: [
    F.taskId(false),
    F.taskIds(
      "Comma-separated task ids to interrupt concurrently. Mutually exclusive with --task-id, --group and --all.",
    ),
    {
      name: "group",
      type: "string",
      placeholder: "GROUPID",
      description:
        "Interrupt every running task of one fan-out round (the `groupId` that `add --count` returns). Mutually exclusive with --task-id, --task-ids and --all.",
    },
    {
      name: "all",
      type: "bool",
      description:
        "Interrupt every running task on this machine. Mutually exclusive with --task-id, --task-ids and --group.",
    },
    {
      name: "tab",
      type: "string",
      placeholder: "TAB",
      description:
        "Interrupt this exact tab (id from `get-task` .tabs[].id). Omitted = the task's canonical engine tab, the same one a bare `send` targets. Only with --task-id.",
    },
  ],
  handler: interruptTask,
}
