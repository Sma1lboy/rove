import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { Task, TaskId, TaskStatus } from "@sma1lboy/rove-core/types/task.ts"
import type { LostWork } from "@sma1lboy/rove-daemon/daemon/contracts/child-contracts.ts"

export class IllegalTransitionError extends Error {
  constructor(
    public readonly from: TaskStatus,
    public readonly to: TaskStatus,
    public readonly taskId: string,
  ) {
    super(`illegal transition for task ${taskId}: ${from} -> ${to}`)
    this.name = "IllegalTransitionError"
  }
}

export class TaskNotFoundError extends Error {
  constructor(taskId: string) {
    super(`task not found: ${taskId}`)
    this.name = "TaskNotFoundError"
  }
}

export function requireTask(store: { get(id: TaskId | string): Task | undefined }, id: TaskId | string): Task {
  const task = store.get(id)
  if (!task) throw new TaskNotFoundError(String(id))
  return task
}

export const DIRTY_WORKTREE_CODE = "DIRTY_WORKTREE"

export function describeDirtyWorktreeWork(
  ignored: readonly string[] | "unknown",
  dirty: readonly string[] = [],
): string {
  if (dirty.length > 0) return `uncommitted or untracked changes: ${namePaths(dirty)}`
  return ignored === "unknown"
    ? "gitignored work this check could not read (git status --ignored failed) — nothing here can confirm it is empty"
    : ignored.length > 0
      ? `gitignored work git status cannot see: ${ignored.join(", ")}`
      : "uncommitted or untracked changes"
}

export const DIRTY_PATHS_SHOWN = 10

function namePaths(paths: readonly string[]): string {
  const shown = paths.slice(0, DIRTY_PATHS_SHOWN).join(", ")
  const more = paths.length - DIRTY_PATHS_SHOWN
  return more > 0 ? `${shown} (+${more} more)` : shown
}

export const LOST_FOR_GOOD = "no snapshot can hold these, forcing deletes them for good"

export function describeLost({ names, reason }: LostWork): string {
  return `${LOST_FOR_GOOD}: ${namePaths(names)}${reason ? ` (${reason})` : ""}`
}

export function describeFinding({ ignored, dirty, lost }: Omit<DirtyFinding, "repo">): string {
  const pending = dirty.length > 0 || ignored.length > 0
  const here = pending || !lost ? describeDirtyWorktreeWork(ignored, dirty) : "work that is only in this worktree"
  return lost ? `${here}; ${describeLost(lost)}` : here
}

export function dirtyRefusalReason(err: unknown): string | null {
  const message = errorMessage(err)
  const at = message.indexOf(DIRTY_WORKTREE_CODE)
  if (at < 0) return null
  return message.slice(at + DIRTY_WORKTREE_CODE.length).replace(/^:\s*/, "")
}

export class DirtyWorktreeError extends Error {
  constructor(
    public readonly taskId: string,
    public readonly ignored: readonly string[] | "unknown" = [],
    public readonly dirty: readonly string[] = [],
    public readonly repo?: string,
    public readonly also: readonly DirtyFinding[] = [],
    public readonly lost?: LostWork | null,
  ) {
    const where = repo ? ` (${repo})` : ""
    const rest = also.map((f) => `; also ${f.repo}: ${describeFinding(f)}`).join("")
    super(
      `${DIRTY_WORKTREE_CODE}: task ${taskId} worktree${where} has ${describeFinding({ ignored, dirty, lost })}${rest}`,
    )
    this.name = "DirtyWorktreeError"
  }
}

export interface DirtyFinding {
  readonly repo: string
  readonly ignored: readonly string[] | "unknown"
  readonly dirty: readonly string[]
  readonly lost?: LostWork | null
}

export class WorktreeRemoveFailedError extends Error {
  constructor(
    public readonly taskId: string,
    public override readonly cause: unknown,
  ) {
    super(`failed to remove worktree for task ${taskId}: ${errorMessage(cause)}`)
    this.name = "WorktreeRemoveFailedError"
  }
}

export const TASK_DELETING_CODE = "TASK_DELETING"

export class TaskDeletingError extends Error {
  constructor(public readonly taskId: string) {
    super(`${TASK_DELETING_CODE}: task ${taskId} is being deleted`)
    this.name = "TaskDeletingError"
  }
}

const MAIN_CHECKOUT_DIRTY_CODE = "MAIN_CHECKOUT_DIRTY"

export class MainCheckoutDirtyError extends Error {
  constructor(
    public readonly repo: string,
    public readonly dir: string,
  ) {
    super(
      `${MAIN_CHECKOUT_DIRTY_CODE}: base checkout at ${dir} has uncommitted changes; commit them before landing (never git stash — the stash stack is shared by every worktree of this repo)`,
    )
    this.name = "MainCheckoutDirtyError"
  }
}

export const EMPTY_BRANCH_CODE = "EMPTY_BRANCH"

export class EmptyBranchError extends Error {
  constructor(
    public readonly branch: string,
    public readonly landedOn: string,
  ) {
    super(
      `${EMPTY_BRANCH_CODE}: '${branch}' has no commits ahead of '${landedOn}' — landing it would be a no-op (the worker may not have delivered anything)`,
    )
    this.name = "EmptyBranchError"
  }
}

export const EMPTY_BRANCH_DIRTY_WORKTREE_CODE = "EMPTY_BRANCH_DIRTY_WORKTREE"

export class EmptyBranchDirtyWorktreeError extends Error {
  constructor(
    public readonly branch: string,
    public readonly landedOn: string,
    public readonly worktreePath: string,
    public readonly files: readonly string[],
  ) {
    const list = files.length > 0 ? files.join(", ") : "(none reported)"
    super(
      `${EMPTY_BRANCH_DIRTY_WORKTREE_CODE}: '${branch}' has no commits ahead of '${landedOn}' but its worktree ${worktreePath} has uncommitted changes (${list}) — commit them in the worktree first, then land again`,
    )
    this.name = "EmptyBranchDirtyWorktreeError"
  }
}

export const MISSING_REF_CODE = "MISSING_REF"

export class MissingRefError extends Error {
  constructor(
    public readonly branch: string,
    public readonly landedOn: string,
    public readonly dir: string,
  ) {
    super(
      `${MISSING_REF_CODE}: '${branch}' does not resolve in the base repo at ${dir} (comparing against '${landedOn}') — the branch was renamed or deleted outside Rove; re-point the task with \`rove api update --branch\` or recreate the branch`,
    )
    this.name = "MissingRefError"
  }
}

const LAND_CONFLICT_CODE = "LAND_CONFLICT"

export class LandConflictError extends Error {
  constructor(
    public readonly taskId: string,
    public readonly branch: string,
    public readonly files: readonly string[],
  ) {
    const list = files.length > 0 ? files.join(", ") : "(none reported)"
    super(`${LAND_CONFLICT_CODE}: merging '${branch}' hit conflicts, merge aborted — conflicted files: ${list}`)
    this.name = "LandConflictError"
  }
}

export const GIT_COMMAND_FAILED_CODE = "GIT_COMMAND_FAILED"

export class GitCommandFailedError extends Error {
  constructor(
    public readonly command: string,
    public readonly stderr: string,
    hint?: string,
  ) {
    const detail = stderr.trim() || "(git printed nothing on stderr)"
    super(`${GIT_COMMAND_FAILED_CODE}: \`git ${command}\` failed — ${detail}${hint ? `; ${hint}` : ""}`)
    this.name = "GitCommandFailedError"
  }
}

const WORKTREE_NAME_TAKEN_CODE = "WORKTREE_NAME_TAKEN"

export class WorktreeNameTakenError extends Error {
  constructor(public readonly worktreeName: string) {
    super(
      `${WORKTREE_NAME_TAKEN_CODE}: worktree name '${worktreeName}' is already in use in this repo — pick another, or omit --worktree-name for a generated one`,
    )
    this.name = "WorktreeNameTakenError"
  }
}

const WORKTREE_PATH_TAKEN_CODE = "WORKTREE_PATH_TAKEN"

export class WorktreePathTakenError extends Error {
  constructor(public readonly worktreePath: string) {
    super(
      `${WORKTREE_PATH_TAKEN_CODE}: the folder at this session's path is not its worktree; move or rename it, then try again: ${worktreePath}`,
    )
    this.name = "WorktreePathTakenError"
  }
}

const INVALID_WORKTREE_NAME_CODE = "INVALID_WORKTREE_NAME"

export class InvalidWorktreeNameError extends Error {
  constructor(public readonly worktreeName: string) {
    super(
      `${INVALID_WORKTREE_NAME_CODE}: worktree name '${worktreeName}' must be a single path segment of letters, digits, '.', '_' or '-' (no '/', no '..', not starting with '.')`,
    )
    this.name = "InvalidWorktreeNameError"
  }
}

export const NOT_A_GIT_REPO_CODE = "NOT_A_GIT_REPO"

export class NotAGitRepoError extends Error {
  constructor(public readonly dir: string) {
    super(
      `${NOT_A_GIT_REPO_CODE}: ${dir} is not inside a git repository, so a child cannot get its own worktree — pass --no-worktree to share the directory`,
    )
    this.name = "NotAGitRepoError"
  }
}

export const REPO_HAS_NO_COMMITS_CODE = "REPO_HAS_NO_COMMITS"
export const REPO_HAS_NO_COMMITS_HINT =
  "make a first commit (`git commit --allow-empty -m init`), or pass --no-worktree to share the directory"

export class RepoHasNoCommitsError extends Error {
  constructor(public readonly dir: string) {
    super(`${REPO_HAS_NO_COMMITS_CODE}: ${dir} has no commits yet, so there is no HEAD to cut a worktree from`)
    this.name = "RepoHasNoCommitsError"
  }
}

export const NOT_A_LINKED_REPO_CODE = "NOT_A_LINKED_REPO"

export class NotALinkedRepoError extends Error {
  constructor(
    public readonly link: string,
    public readonly available: readonly string[],
  ) {
    super(
      `${NOT_A_LINKED_REPO_CODE}: '${link}' is not a top-level symlink to a git checkout in the parent workspace (linked repos: ${available.length > 0 ? available.join(", ") : "none"})`,
    )
    this.name = "NotALinkedRepoError"
  }
}

export const REMOTE_PARENT_UNSUPPORTED_CODE = "REMOTE_PARENT_UNSUPPORTED"

export class RemoteParentUnsupportedError extends Error {
  constructor(public readonly taskId: string) {
    super(
      `${REMOTE_PARENT_UNSUPPORTED_CODE}: task ${taskId} lives on a remote project — add the child from that machine's rove`,
    )
    this.name = "RemoteParentUnsupportedError"
  }
}

export type ReparentRefusal =
  | "PARENT_NOT_FOUND"
  | "PARENT_IS_SELF"
  | "PARENT_CYCLE"
  | "PARENT_ARCHIVED"
  | "TASK_NOT_MOVABLE"
  | typeof REMOTE_PARENT_UNSUPPORTED_CODE

export class ReparentRefusedError extends Error {
  constructor(
    public readonly code: ReparentRefusal,
    detail: string,
  ) {
    super(`${code}: ${detail}`)
    this.name = "ReparentRefusedError"
  }
}

export type MoveRefusal =
  | "TASK_NOT_MOVABLE"
  | "CHILD_NOT_MOVABLE"
  | "SAME_PROJECT"
  | "REMOTE_MOVE_UNSUPPORTED"
  | "HOME_NOT_A_PROJECT"

export class MoveRefusedError extends Error {
  constructor(
    public readonly code: MoveRefusal,
    detail: string,
  ) {
    super(`${code}: ${detail}`)
    this.name = "MoveRefusedError"
  }
}

export const TOO_MANY_REPOS_CODE = "TOO_MANY_REPOS"

export class TooManyReposError extends Error {
  constructor(count: number, cap: number) {
    super(`${TOO_MANY_REPOS_CODE}: ${count} repos exceed the cap of ${cap} per task (the first is the primary)`)
    this.name = "TooManyReposError"
  }
}

export const REPO_DUPLICATE_CODE = "REPO_DUPLICATE"

export class RepoDuplicateError extends Error {
  constructor(public readonly repo: string) {
    super(`${REPO_DUPLICATE_CODE}: ${repo} is listed more than once (a subdirectory resolves to its repo root)`)
    this.name = "RepoDuplicateError"
  }
}

export const REMOTE_EXTRA_UNSUPPORTED_CODE = "REMOTE_EXTRA_UNSUPPORTED"

export class RemoteExtraUnsupportedError extends Error {
  constructor(public readonly repo: string) {
    super(
      `${REMOTE_EXTRA_UNSUPPORTED_CODE}: ${repo} is a remote project — a task spanning several repos must keep all of them local`,
    )
    this.name = "RemoteExtraUnsupportedError"
  }
}

export class ExtraRepoNotGitError extends Error {
  constructor(public readonly repo: string) {
    super(
      `${NOT_A_GIT_REPO_CODE}: ${repo} is not a git repository — every repo of a task needs one to cut its worktree and branch from`,
    )
    this.name = "ExtraRepoNotGitError"
  }
}

export const FORK_UNSUPPORTED_CODE = "FORK_UNSUPPORTED"

export class ForkUnsupportedError extends Error {
  constructor(reason: string) {
    super(`${FORK_UNSUPPORTED_CODE}: ${reason}`)
    this.name = "ForkUnsupportedError"
  }
}
