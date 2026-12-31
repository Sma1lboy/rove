import type { CheckpointsLeft, LostWork } from "../contracts/child-contracts.ts"
import type { DaemonTask } from "../contracts/contracts.ts"
import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"

const SUBSYSTEM = "task-deletion-audit"

export interface DeletionOrigin {
  readonly clientId: number
  readonly requestedBy?: { readonly taskId: string; readonly tabId: string }
}

function originText(origin: DeletionOrigin | undefined, task: DaemonTask | undefined): string {
  const parts: string[] = []
  if (origin) parts.push(`client=${origin.clientId}`)
  if (origin?.requestedBy) parts.push(`by=${origin.requestedBy.taskId}::${origin.requestedBy.tabId}`)
  const dispatcher = task?.dispatcher
  if (dispatcher) parts.push(`spawnedBy=${dispatcher.taskId}::${dispatcher.tabId}`)
  return parts.length > 0 ? ` (${parts.join(" ")})` : ""
}

function subjectText(task: DaemonTask | undefined, taskId: string): string {
  if (!task) return `task ${taskId}`
  const bits = [`task ${taskId}`, `title=${JSON.stringify(task.title)}`, `kind=${task.kind}`]
  if (task.branch) bits.push(`branch=${task.branch}`)
  if (task.worktreePath) bits.push(`worktree=${task.worktreePath}`)
  return bits.join(" ")
}

export function auditDeletionRequested(
  taskId: string,
  task: DaemonTask | undefined,
  origin: DeletionOrigin | undefined,
  opts: { force?: boolean; deleteBranch?: boolean } = {},
): void {
  logDaemonInfo(
    SUBSYSTEM,
    `requested ${subjectText(task, taskId)} force=${opts.force === true} deleteBranch=${opts.deleteBranch === true}${originText(origin, task)}`,
  )
}

export function auditDeletionRemoved(taskId: string, task: DaemonTask | undefined): void {
  logDaemonInfo(SUBSYSTEM, `removed ${subjectText(task, taskId)}`)
}

export function auditDeletionBranchKept(taskId: string, branch: string, reason: string): void {
  logDaemonInfo(
    SUBSYSTEM,
    `branch kept task ${taskId} branch=${branch} — git refused the delete: ${reason.replace(/\s+/g, " ").trim()}. Nothing else will remove it; \`git branch -D ${branch}\` does, and drops its reflog with it.`,
  )
}

export function auditCheckpointsLeft({ taskId, to, count }: CheckpointsLeft): void {
  logDaemonInfo(
    SUBSYSTEM,
    `${count ?? "some"} checkpoints of task ${taskId} were not handed over to task ${to}. They are still in the repository: git for-each-ref refs/rove/checkpoints/${taskId}`,
  )
}

export function auditDeletionFailed(taskId: string, task: DaemonTask | undefined, err: unknown): void {
  const cause = err instanceof Error ? err : new Error(String(err))
  const context = `failed ${subjectText(task, taskId)} — session teardown and activity/inbox cleanup ALREADY ran; the worktree directory and task entry remain. Reason: `
  const line = new Error(`${context}${cause.message}`)
  line.name = cause.name
  const frames = cause.stack?.split("\n").slice(1) ?? []
  if (frames.length > 0) line.stack = [`${line.name}: ${line.message}`, ...frames].join("\n")
  logDaemonError(SUBSYSTEM, line)
}

function recoveryText(ref: string, commit: string, repo?: string, uncaptured: readonly string[] = []): string {
  const at = repo ? ` -C ${repo}` : ""
  const gap = uncaptured.length > 0 ? ` NOT captured: ${uncaptured.join(", ")}.` : ""
  return (
    `work saved to ${ref} (${commit}).${gap} Recover with: ` +
    `git${at} show ${ref}  |  git${at} restore --source=${ref} -- <path>  |  ` +
    `list all: git${at} for-each-ref refs/rove/salvage`
  )
}

export function auditDeletionSalvaged(
  taskId: string,
  ref: string,
  commit: string,
  repo?: string,
  uncaptured: readonly string[] = [],
): void {
  logDaemonInfo(SUBSYSTEM, `salvaged task ${taskId} — ${recoveryText(ref, commit, repo, uncaptured)}`)
}

export function auditWorktreeSalvaged(
  worktreePath: string,
  ref: string,
  commit: string,
  uncaptured: readonly string[] = [],
): void {
  logDaemonInfo(SUBSYSTEM, `salvaged worktree ${worktreePath} — ${recoveryText(ref, commit, undefined, uncaptured)}`)
}

export function auditWorkLost(worktreePath: string, { names, reason }: LostWork, taskId?: string): void {
  const what = `${names.join(", ")}${reason ? ` (${reason})` : ""}`
  logDaemonInfo(
    SUBSYSTEM,
    `removing ${worktreePath}${taskId ? ` of task ${taskId}` : ""} — NOT in any snapshot: ${what}`,
  )
}

export function auditDeletionResidue(taskId: string, worktreePath: string, reason: string): void {
  const advice = "Nothing further is needed in Rove; remove the directory by hand if you want the disk space."
  logDaemonInfo(
    SUBSYSTEM,
    `removed task ${taskId} — git deregistered the worktree but could NOT delete ${worktreePath} (${reason}). ${advice}`,
  )
}

export function auditWorktreeResidue(worktreePath: string, reason: string): void {
  logDaemonInfo(SUBSYSTEM, `deregistered ${worktreePath} but could NOT delete the directory (${reason})`)
}
