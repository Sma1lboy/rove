import { botSessionArchived } from "@sma1lboy/rove-core/bots/session.ts"
import { type DaemonRpc, taskRows } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { resolveCommandProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { type CodePlace, codeThere, publishPreflight, publishThere } from "@sma1lboy/rove-core/machines/code-there.ts"
import {
  DIRTY_WORKTREE_CODE,
  EMPTY_BRANCH_DIRTY_WORKTREE_CODE,
  LOST_FOR_GOOD,
  describeLost,
} from "@sma1lboy/rove-core/orchestrator/errors.ts"
import { canonicalize } from "@sma1lboy/rove-core/orchestrator/worktree/paths.ts"
import type { CheckpointsLeft, LostWork, RemovalNews } from "@sma1lboy/rove-daemon/daemon/contracts/child-contracts.ts"
import type { LandResult } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { TeardownScope } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import { pathWithin, samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { refuseSshSession } from "@sma1lboy/rove-daemon/ssh-session.ts"
import { gitRepoOf } from "@sma1lboy/rove-daemon/task-tree.ts"
import { workspaceCapabilities } from "@sma1lboy/rove-daemon/workspace.ts"
import { branchTip, reportBranchDeletion } from "../../review/delete-branch-report.ts"
import { promptlessTasks } from "../../review/list-filter.ts"
import { type Dispatcher, ownSession } from "../../runtime/dispatcher.ts"
import { refuseProject } from "../../runtime/project-limit.ts"
import { ApiError, type VerbContext, splitDaemonCode } from "../../verbs/types.ts"
import { DEFAULT_BATCH_CONCURRENCY, batchFailureRow, mapConcurrent, parseTaskIds } from "../batch-helpers.ts"
import { daemonOf } from "../handler-helpers.ts"
import { commitRecovery } from "./lifecycle-recovery.ts"

const DELETE_WAIT_TIMEOUT_MS = 60_000
const DELETE_POLL_INTERVAL_MS = 250

interface DeleteSubject {
  readonly title?: string
  readonly repo: string
  readonly gitRepo?: string
  readonly branch?: string
  readonly worktreePath?: string
}

interface QueuedDelete {
  readonly taskId: string
  readonly res: {
    readonly taskId: string
    readonly queued: boolean
    readonly deleted?: string[]
    readonly teardown?: Record<string, TeardownScope>
    readonly checkpointsLeft?: readonly CheckpointsLeft[]
    readonly lost?: readonly (LostWork & { readonly worktreePath: string })[]
  }
  readonly removing: readonly string[]
  readonly subject?: DeleteSubject
  readonly tip?: string
}

async function resolveGroupMemberIds(daemon: DaemonRpc, groupId: string): Promise<string[]> {
  const tasks = await taskRows(daemon, ["id", "groupId"])
  const members = tasks.filter((t) => t.groupId === groupId)
  if (members.length === 0) {
    throw new ApiError(`no tasks in group ${groupId}`, "TASK_NOT_FOUND", {
      hint: "the groupId is the one `add --count` returned; any surviving sibling's `.groupId` in `list` recovers it",
      nextCommandArgs: ["api", "list"],
    })
  }
  return members.map((t) => t.id)
}

export async function deleteTask(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const groupId = ctx.args.str("group")
  const taskIdFlag = ctx.args.str("task-id")
  const taskIdsFlag = ctx.args.str("task-ids")
  const selectors = [taskIdFlag !== undefined, taskIdsFlag !== undefined, groupId !== undefined].filter(Boolean).length
  if (selectors > 1) throw new ApiError("pass one of --task-id, --task-ids or --group", "BAD_FLAG")
  if (selectors === 0) {
    throw new ApiError("delete needs --task-id ID, --task-ids id1,id2 or --group GROUPID", "MISSING_TARGET")
  }
  const self = await ownSession(daemon)
  if (taskIdFlag !== undefined) {
    const queued = await queueDeletion(ctx, taskIdFlag, self)
    return finalizeDeletion(ctx, queued)
  }

  const ids = taskIdsFlag !== undefined ? parseTaskIds(taskIdsFlag) : await resolveGroupMemberIds(daemon, groupId!)
  const queued = await mapConcurrent(ids, DEFAULT_BATCH_CONCURRENCY, async (id) => {
    try {
      return { ok: true as const, queued: await queueDeletion(ctx, id, self) }
    } catch (err) {
      return { ok: false as const, row: batchFailureRow(id, err) }
    }
  })
  const results = await mapConcurrent(queued, DEFAULT_BATCH_CONCURRENCY, async (entry) => {
    if (!entry.ok) return entry.row
    try {
      return await finalizeDeletion(ctx, entry.queued)
    } catch (err) {
      return batchFailureRow(entry.queued.taskId, err)
    }
  })
  const failures = results.filter((r) => (r as { status?: string }).status === "failed").length
  return { ...(groupId !== undefined ? { groupId } : {}), count: ids.length, failures, results }
}

function tellLost(worktreePath: string, lost: LostWork): void {
  process.stderr.write(`${worktreePath}: ${describeLost(lost)}\n`)
}

async function queueDeletion(ctx: VerbContext, taskId: string, self: Dispatcher | null): Promise<QueuedDelete> {
  const daemon = daemonOf(ctx)
  const force = ctx.args.bool("force") ?? false
  const deleteBranch = ctx.args.bool("delete-branch") ?? false
  const deleteRemote = ctx.args.bool("delete-remote") ?? false
  const cascade = ctx.args.bool("cascade") ?? false
  const subject =
    deleteBranch || deleteRemote
      ? (await daemon.request<{ task: DeleteSubject }>("task.get", { taskId })).task
      : undefined
  if (deleteRemote && subject) refuseSshSession(subject, "delete --delete-remote")
  const tip = deleteBranch && subject?.branch ? branchTip(gitRepoOf(subject), subject.branch) : undefined
  let res: QueuedDelete["res"]
  try {
    res = (await daemon.request("task.delete", {
      taskId,
      force,
      deleteBranch,
      ...(cascade ? { cascade } : {}),
      ...(self ? { requestedByTaskId: self.taskId, requestedByTabId: self.tabId } : {}),
    })) as QueuedDelete["res"]
  } catch (err) {
    throw deleteRecoveryError(err, taskId)
  }
  for (const lost of res.lost ?? []) tellLost(lost.worktreePath, lost)
  const removing = res.deleted ?? [taskId]
  for (const id of removing) await ctx.runtime.tearDownSession(id, res.teardown?.[id])
  return { taskId, res, removing, subject, tip }
}

async function finalizeDeletion(ctx: VerbContext, entry: QueuedDelete): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const { res, removing, subject, tip } = entry
  if (!res.queued) return { ...res, status: "not_found" as const }
  if (!ctx.args.bool("wait") && !subject) return { ...res, status: "queued" as const }
  const outcomes = await Promise.all(removing.map((id) => awaitDeletion(daemon, id)))
  const outcome =
    outcomes.find((o) => o.status === "failed") ?? outcomes.find((o) => o.status === "pending") ?? outcomes[0]
  if (!outcome) return { ...res, status: "removed" as const }
  const force = ctx.args.bool("force") ?? false
  const deleteBranch = ctx.args.bool("delete-branch") ?? false
  const deleteRemote = ctx.args.bool("delete-remote") ?? false
  const branch =
    subject && outcome.status === "removed"
      ? await reportBranchDeletion(gitRepoOf(subject), subject.branch ?? "", {
          deleteBranch,
          force,
          deleteRemote,
          tip,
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
  const tasks = await promptlessTasks(daemon)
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
    const tasks = await taskRows(daemon, ["id", "deletion"])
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

async function archiveOne(ctx: VerbContext, taskId: string, archived: boolean) {
  const only = archived ? undefined : ctx.args.str("only")
  const adopt = archived ? undefined : ctx.args.str("adopt")
  const res = await daemonOf(ctx).request<{ archived: string[]; changed?: string[]; promoted?: string[] }>(
    "task.archive",
    {
      taskId,
      archived,
      force: archived && (ctx.args.bool("force") ?? false),
      ...(archived && ctx.args.bool("promote-children") ? { promote: true } : {}),
      ...(only !== undefined ? { only: parseTaskIds(only) } : {}),
      ...(adopt !== undefined ? { adopt: parseTaskIds(adopt) } : {}),
    },
  )
  await botSessionArchived(daemonOf(ctx), taskId, archived)
  return {
    taskId,
    archived,
    ids: res.archived,
    ...(res.changed ? { changed: res.changed } : {}),
    ...(res.promoted ? { promoted: res.promoted } : {}),
  }
}

async function setArchived(ctx: VerbContext, archived: boolean): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const taskIdFlag = ctx.args.str("task-id")
  const taskIdsFlag = ctx.args.str("task-ids")
  const groupId = ctx.args.str("group")
  const verb = archived ? "archive" : "unarchive"
  const selectors = [taskIdFlag !== undefined, taskIdsFlag !== undefined, groupId !== undefined].filter(Boolean).length
  if (selectors > 1) throw new ApiError("pass one of --task-id, --task-ids or --group", "BAD_FLAG")
  if (selectors === 0) {
    throw new ApiError(`${verb} needs --task-id ID, --task-ids id1,id2 or --group GROUPID`, "MISSING_TARGET")
  }
  const dryRun = archived && ctx.args.bool("dry-run") === true
  if (taskIdFlag !== undefined && !dryRun) return archiveOne(ctx, taskIdFlag, archived)

  const listed = taskIdFlag ?? taskIdsFlag
  const ids = listed !== undefined ? parseTaskIds(listed) : await resolveGroupMemberIds(daemon, groupId!)
  if (dryRun) return daemon.request("task.archivePreflight", { taskIds: ids })
  const results = await mapConcurrent(ids, DEFAULT_BATCH_CONCURRENCY, async (id) => {
    try {
      const done = await archiveOne(ctx, id, archived)
      return { ...done, status: archived ? ("archived" as const) : ("unarchived" as const) }
    } catch (err) {
      return batchFailureRow(id, err)
    }
  })
  const failures = results.filter((r) => r.status === "failed").length
  return { ...(groupId !== undefined ? { groupId } : {}), archived, count: ids.length, failures, results }
}

export const archiveTask = (ctx: VerbContext): Promise<unknown> => setArchived(ctx, true)
export const unarchiveTask = (ctx: VerbContext): Promise<unknown> => setArchived(ctx, false)

export async function land(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const taskId = ctx.args.require("task-id")
  const repo = ctx.args.str("repo")
  const there = codeThere((await daemon.request<{ task: SerializedTask }>("task.get", { taskId })).task)
  if (there) return landThere(ctx, taskId, there)
  if (ctx.args.bool("dry-run") === true) {
    const res = await daemon.request<{ result: unknown }>("task.landPreflight", {
      taskId,
      prs: true,
      ...(repo ? { repo } : {}),
    })
    return res.result
  }
  const verification = ctx.args.bool("verify")
    ? await (await import("../../review/land-review.ts")).reviewLand(ctx, taskId)
    : undefined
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
  return { ok: true, taskId, ...res.result, ...(verification ? { verification } : {}) }
}

const MERGE_FLAGS = ["strategy", "delete-branch", "remove-worktree", "repo"]

async function landThere(ctx: VerbContext, taskId: string, there: CodePlace): Promise<unknown> {
  const { machine } = there
  if (ctx.args.bool("dry-run") === true) return { ...(await publishPreflight(there)), machine }
  if (ctx.args.bool("verify"))
    throw new ApiError(
      `this task's files are on "${machine}"; review them there with verify, then land`,
      "VERIFY_UNSUPPORTED",
      { machine, nextCommandArgs: ["api", "verify", "--machine", machine, "--task-id", there.taskId] },
    )
  const flag = MERGE_FLAGS.find((name) => ctx.args.present(name))
  if (flag)
    throw new ApiError(
      `--${flag} does nothing here: this task's files are on "${machine}", so land pushes its branch from there and opens a pull request`,
      "BAD_FLAG",
      { machine, hint: "run land without it, and merge the pull request" },
    )
  return { ...(await publishThere(there)), ok: true, taskId, machine }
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
  return new ApiError(
    splitDaemonCode(message)?.rest ?? message,
    EMPTY_BRANCH_DIRTY_WORKTREE_CODE,
    commitRecovery(taskId, branch),
  )
}

export { commitRecovery }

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

export interface WorktreeRemoval extends RemovalNews {
  readonly removed: boolean
  readonly residue?: { readonly path: string; readonly reason: string }
}

export async function removeTaskWorktree(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const taskId = ctx.args.require("task-id")
  const force = ctx.args.bool("force") ?? false
  const { task } = await daemon.request<{ task: SerializedTask }>("task.get", { taskId })
  const worktreePath = removableWorktree(ctx, task)
  const remove = (forced: boolean) =>
    daemon.request<WorktreeRemoval>("worktree.remove", { path: worktreePath, force: forced })
  const res = await remove(false).catch(async (err) => {
    if (!force) throw err
    const refused = errorMessage(err)
    const told = refused.includes(LOST_FOR_GOOD)
    if (told) process.stderr.write(`${refused}\n`)
    const done = await remove(true)
    if (done.lost && !told) tellLost(worktreePath, done.lost)
    return done
  })
  return { ok: true, taskId, worktreePath, branch: task.branch, ...res }
}

export async function adopt(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const { args } = ctx
  const repo = args.requireRepo("repo")
  await refuseProject(ctx, repo, "adopts")
  const input: Record<string, string> = {
    repo,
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
