import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { resolveCommandProtocol } from "@sma1lboy/rove-core/engine/engine-presets.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/error-message.ts"
import { DIRTY_WORKTREE_CODE, EMPTY_BRANCH_DIRTY_WORKTREE_CODE } from "@sma1lboy/rove-core/orchestrator/errors.ts"
import { canonicalize } from "@sma1lboy/rove-core/orchestrator/worktree/paths.ts"
import type { LandResult } from "@sma1lboy/rove-daemon/daemon/contracts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"
import type { TeardownScope } from "@sma1lboy/rove-daemon/daemon/pty-alias"
import { pathWithin, samePath } from "@sma1lboy/rove-daemon/path-identity"
import { gitRepoOf } from "@sma1lboy/rove-daemon/task-tree"
import { workspaceCapabilities } from "@sma1lboy/rove-daemon/workspace"
import { reportBranchDeletion } from "./delete-branch-report.ts"
import { type Dispatcher, ownSession } from "./dispatcher.ts"
import { daemonOf } from "./handler-helpers.ts"
import { ApiError, type VerbContext, splitDaemonCode } from "./types.ts"

const DELETE_WAIT_TIMEOUT_MS = 60_000
const DELETE_POLL_INTERVAL_MS = 250

export async function deleteTask(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const groupId = ctx.args.str("group")
  const taskIdFlag = ctx.args.str("task-id")
  if (groupId && taskIdFlag) throw new ApiError("pass --task-id or --group, not both", "BAD_FLAG")
  if (!groupId && !taskIdFlag) throw new ApiError("delete needs --task-id ID or --group GROUPID", "MISSING_TARGET")
  const self = await ownSession(daemon)
  if (!groupId) return deleteOne(ctx, taskIdFlag as string, self)

  const { tasks } = await daemon.request<{ tasks: SerializedTask[] }>("task.list")
  const members = tasks.filter((t) => t.groupId === groupId)
  if (members.length === 0) {
    throw new ApiError(`no tasks in group ${groupId}`, "TASK_NOT_FOUND", {
      hint: "the groupId is the one `add --count` returned; any surviving sibling's `.groupId` in `list` recovers it",
      nextCommandArgs: ["api", "list"],
    })
  }
  const results: unknown[] = []
  for (const task of members) {
    try {
      results.push(await deleteOne(ctx, task.id, self))
    } catch (err) {
      const message = errorMessage(err)
      const code = err instanceof ApiError ? err.code : splitDaemonCode(message)?.code
      results.push({
        taskId: task.id,
        status: "failed" as const,
        error: message,
        ...(code ? { code } : {}),
      })
    }
  }
  const failures = results.filter((r) => (r as { status?: string }).status === "failed").length
  return { groupId, count: members.length, failures, results }
}

async function deleteOne(ctx: VerbContext, taskId: string, self: Dispatcher | null): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const force = ctx.args.bool("force") ?? false
  const deleteBranch = ctx.args.bool("delete-branch") ?? false
  const deleteRemote = ctx.args.bool("delete-remote") ?? false
  const cascade = ctx.args.bool("cascade") ?? false
  const subject =
    deleteBranch || deleteRemote
      ? (
          await daemon.request<{ task: { repo: string; gitRepo?: string; branch?: string; worktreePath?: string } }>(
            "task.get",
            {
              taskId,
            },
          )
        ).task
      : undefined
  let res: { taskId: string; queued: boolean; deleted?: string[]; teardown?: Record<string, TeardownScope> }
  try {
    res = (await daemon.request("task.delete", {
      taskId,
      force,
      deleteBranch,
      ...(cascade ? { cascade } : {}),
      ...(self ? { requestedByTaskId: self.taskId, requestedByTabId: self.tabId } : {}),
    })) as typeof res
  } catch (err) {
    throw deleteRecoveryError(err, taskId)
  }
  const removing = res.deleted ?? [taskId]
  for (const id of removing) await ctx.runtime.tearDownSession(id, res.teardown?.[id])
  if (!res.queued) return { ...res, status: "not_found" as const }
  if (!ctx.args.bool("wait") && !subject) return { ...res, status: "queued" as const }
  const outcomes = []
  for (const id of removing) outcomes.push(await awaitDeletion(daemon, id))
  const outcome =
    outcomes.find((o) => o.status === "failed") ?? outcomes.find((o) => o.status === "pending") ?? outcomes[0]
  if (!outcome) return { ...res, status: "removed" as const }
  const branch =
    subject && outcome.status === "removed"
      ? await reportBranchDeletion(gitRepoOf(subject), subject.branch ?? "", {
          deleteBranch,
          force,
          deleteRemote,
          heldBy: await branchHolder(daemon, subject, removing),
        })
      : undefined
  return { ...res, ...outcome, ...(branch ? { branch } : {}) }
}

async function branchHolder(
  daemon: DaemonRpc,
  subject: { repo: string; gitRepo?: string; branch?: string; worktreePath?: string },
  gone: readonly string[],
): Promise<string | undefined> {
  const { tasks } = await daemon.request<{ tasks: SerializedTask[] }>("task.list")
  const holder = tasks.find(
    (t) =>
      !gone.includes(t.id) &&
      ((subject.worktreePath && t.worktreePath && samePath(t.worktreePath, subject.worktreePath)) ||
        (subject.branch &&
          t.branch === subject.branch &&
          gitRepoOf(t) === gitRepoOf(subject) &&
          workspaceCapabilities(t).ownsBranch)),
  )
  return holder?.title
}

async function awaitDeletion(
  daemon: DaemonRpc,
  taskId: string,
): Promise<{ status: "removed" | "failed" | "pending"; error?: string }> {
  const deadline = Date.now() + DELETE_WAIT_TIMEOUT_MS
  for (;;) {
    const { tasks } = await daemon.request<{ tasks: SerializedTask[] }>("task.list")
    const task = tasks.find((t) => t.id === taskId)
    if (!task) return { status: "removed" }
    const deletion = task.deletion
    if (deletion?.phase === "error") {
      return { status: "failed", error: deletion.error ?? "worktree removal failed" }
    }
    if (Date.now() >= deadline) return { status: "pending" }
    await new Promise((resolve) => setTimeout(resolve, DELETE_POLL_INTERVAL_MS))
  }
}

async function setArchived(ctx: VerbContext, archived: boolean): Promise<unknown> {
  const taskId = ctx.args.require("task-id")
  const res = await daemonOf(ctx).request<{ archived: string[] }>("task.archive", {
    taskId,
    archived,
    force: archived && (ctx.args.bool("force") ?? false),
    ...(archived && ctx.args.bool("promote-children") ? { promote: true } : {}),
  })
  return { taskId, archived, ids: res.archived }
}

export const archiveTask = (ctx: VerbContext): Promise<unknown> => setArchived(ctx, true)
export const unarchiveTask = (ctx: VerbContext): Promise<unknown> => setArchived(ctx, false)

export async function land(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const taskId = ctx.args.require("task-id")
  const repo = ctx.args.str("repo")
  if (ctx.args.bool("dry-run") === true) {
    const res = await daemon.request<{ result: unknown }>("task.landPreflight", { taskId, ...(repo ? { repo } : {}) })
    return res.result
  }
  const strategy = ctx.args.str("strategy") === "squash" ? "squash" : "merge"
  let res: { result: LandResult }
  try {
    res = await daemon.request<{ result: LandResult }>("task.land", {
      taskId,
      strategy,
      deleteBranch: ctx.args.bool("delete-branch") ?? false,
      removeWorktree: ctx.args.bool("remove-worktree"),
      ...(ctx.caller.cwd !== undefined ? { callerCwd: ctx.caller.cwd } : {}),
      ...(repo ? { repo } : {}),
    })
  } catch (err) {
    throw landStoppedError(err, taskId) ?? landRecoveryError(err, taskId)
  }
  return { ok: true, taskId, ...res.result }
}

interface LandStoppedData {
  readonly stopped?: { readonly repo: string; readonly code: string }
  readonly repos?: LandResult["repos"]
}

function landStoppedError(err: unknown, taskId: string): ApiError | null {
  const data =
    err instanceof Error && err.name === "LandStoppedError" ? (err as { data?: LandStoppedData }).data : undefined
  if (!data?.stopped) return null
  const head = landRecoveryError(err, taskId)
  const recovery = head instanceof ApiError ? head.data : undefined
  const message = errorMessage(err)
  return new ApiError(splitDaemonCode(message)?.rest ?? message, data.stopped.code, {
    taskId,
    failedRepo: data.stopped.repo,
    repos: data.repos,
    hint: `repos that already landed stay landed — fix ${data.stopped.repo}, then run \`land\` again: it resumes with the repos still pending`,
    ...recovery,
  })
}

function landRecoveryError(err: unknown, taskId: string): unknown {
  const message = errorMessage(err)
  if (!message.includes(EMPTY_BRANCH_DIRTY_WORKTREE_CODE)) return err
  const branch = /EMPTY_BRANCH_DIRTY_WORKTREE: '([^']+)'/.exec(message)?.[1] ?? "your task branch"
  return new ApiError(splitDaemonCode(message)?.rest ?? message, EMPTY_BRANCH_DIRTY_WORKTREE_CODE, {
    hint: "the worker wrote files but never committed them — send it back to commit its own work, then land again",
    nextCommandArgs: [
      "api",
      "send",
      "--task-id",
      taskId,
      "--prompt",
      `your work is uncommitted on ${branch} — commit it yourself with a proper message, then report back`,
    ],
  })
}

function deleteRecoveryError(err: unknown, taskId: string): unknown {
  const message = errorMessage(err)
  const coded = splitDaemonCode(message)
  if (coded?.code !== DIRTY_WORKTREE_CODE) return err
  return new ApiError(coded.rest, DIRTY_WORKTREE_CODE, {
    taskId,
    hint: "the worktree still holds work this delete would destroy — the message names it, and a gitignored path never shows in `git status`. Send the worker back to commit it, or pass --force to delete the task AND discard that work",
    nextCommandArgs: [
      "api",
      "send",
      "--task-id",
      taskId,
      "--prompt",
      "your worktree still holds work that this cleanup would destroy (it may be gitignored, so `git status` will not show it — check `git status --ignored`). Commit it yourself with a proper message, then report back",
    ],
  })
}

export function removableWorktree(ctx: VerbContext, task: SerializedTask): string {
  const worktreePath = (task.worktreePath ?? "").trim()
  if (!worktreePath) {
    throw new ApiError(`task ${task.id} has no worktree on disk`, "NO_WORKTREE", {
      hint: "nothing to remove — `ensure-worktree` materialises one",
    })
  }
  const wt = canonicalize(worktreePath)
  if (samePath(wt, canonicalize(gitRepoOf(task)))) {
    throw new ApiError(
      `refusing to remove ${worktreePath} — it is the project's own checkout, not a Rove worktree`,
      "BASE_CHECKOUT",
    )
  }
  if (ctx.caller.cwd !== undefined && pathWithin(wt, canonicalize(ctx.caller.cwd)) !== null) {
    throw new ApiError(
      `refusing to remove the caller's own worktree (${worktreePath}) — re-run from outside it`,
      "CALLER_WORKTREE",
    )
  }
  return worktreePath
}

export interface WorktreeRemoval {
  readonly removed: boolean
  readonly residue?: { readonly path: string; readonly reason: string }
}

export async function removeTaskWorktree(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const taskId = ctx.args.require("task-id")
  const force = ctx.args.bool("force") ?? false
  const { task } = await daemon.request<{ task: SerializedTask }>("task.get", { taskId })
  const worktreePath = removableWorktree(ctx, task)
  const res = await daemon.request<WorktreeRemoval>("worktree.remove", { path: worktreePath, force })
  return { ok: true, taskId, worktreePath, branch: task.branch, ...res }
}

export async function adopt(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const { args } = ctx
  const input: Record<string, string> = {
    repo: args.requireRepo("repo"),
    worktreePath: args.requirePath("worktree"),
  }
  const branch = args.str("branch")
  if (branch) input.branch = branch
  const command = args.str("command")
  if (command) {
    input.command = command
    input.vendor = resolveCommandProtocol(command)
  }
  const title = args.str("title")
  if (title) input.title = title
  return daemon.request<{ task: SerializedTask }>("worktree.adopt", input)
}
