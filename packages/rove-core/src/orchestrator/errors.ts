import { errorMessage } from "@sma1lboy/rove-core/lib/error-message.ts"
import type { TaskStatus } from "@sma1lboy/rove-core/types/task.ts"

/** Thrown when a state-machine transition is illegal. */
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

/** Thrown when a task id cannot be resolved. */
export class TaskNotFoundError extends Error {
  constructor(taskId: string) {
    super(`task not found: ${taskId}`)
    this.name = "TaskNotFoundError"
  }
}

/**
 * Stable sentinel in {@link DirtyWorktreeError}'s message. The daemon RPC layer
 * rebuilds errors as `new Error(message)` (`name` does NOT survive the wire),
 * so remote callers match `err.message.includes(...)`.
 */
export const DIRTY_WORKTREE_CODE = "DIRTY_WORKTREE"

/**
 * Thrown when deleting a task whose worktree has uncommitted / untracked
 * changes without `force`; the UI matches {@link DIRTY_WORKTREE_CODE} and
 * re-prompts for force-delete.
 *
 * `ignored` names the gitignored paths behind the refusal — `git status` can't
 * see them, so the paths are the only way the refusal is actionable.
 * `"unknown"` means the ignored listing did not run; it refuses through the
 * SAME error on purpose, since a force re-prompt is exactly what an
 * unverifiable worktree needs.
 *
 * {@link describeDirtyWorktreeWork} is shared with `GitWorktreeManager.remove`'s
 * refusals — remote callers see only the message either way.
 */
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

/** Paths a dirty refusal names before collapsing the rest into a count. */
export const DIRTY_PATHS_SHOWN = 10

function namePaths(paths: readonly string[]): string {
  const shown = paths.slice(0, DIRTY_PATHS_SHOWN).join(", ")
  const more = paths.length - DIRTY_PATHS_SHOWN
  return more > 0 ? `${shown} (+${more} more)` : shown
}

/**
 * What a {@link DIRTY_WORKTREE_CODE} refusal says after its code, or `null`
 * when `err` is not one. Matches the message because `name` does not survive
 * the daemon wire.
 */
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
    /** Porcelain-dirty paths; empty when only gitignored work refused. */
    public readonly dirty: readonly string[] = [],
    /** Which repo of a multi-repo task this finding is in; absent for a one-repo task. */
    public readonly repo?: string,
    /** The other repos the same gate found dirty. */
    public readonly also: readonly DirtyFinding[] = [],
  ) {
    const where = repo ? ` (${repo})` : ""
    const rest = also.map((f) => `; also ${f.repo}: ${describeDirtyWorktreeWork(f.ignored, f.dirty)}`).join("")
    super(
      `${DIRTY_WORKTREE_CODE}: task ${taskId} worktree${where} has ${describeDirtyWorktreeWork(ignored, dirty)}${rest}`,
    )
    this.name = "DirtyWorktreeError"
  }
}

/** One repo's share of a {@link DirtyWorktreeError}. */
export interface DirtyFinding {
  readonly repo: string
  readonly ignored: readonly string[] | "unknown"
  readonly dirty: readonly string[]
}

/** `git worktree remove` failed (locked, permission, corrupt git-dir); the index
 *  entry is kept so the orphan stays visible and re-deletable. */
export class WorktreeRemoveFailedError extends Error {
  constructor(
    public readonly taskId: string,
    public override readonly cause: unknown,
  ) {
    super(`failed to remove worktree for task ${taskId}: ${errorMessage(cause)}`)
    this.name = "WorktreeRemoveFailedError"
  }
}

/** Stable wire-visible marker for attempts to reactivate a deleting task. */
export const TASK_DELETING_CODE = "TASK_DELETING"

export class TaskDeletingError extends Error {
  constructor(public readonly taskId: string) {
    super(`${TASK_DELETING_CODE}: task ${taskId} is being deleted`)
    this.name = "TaskDeletingError"
  }
}

/** Wire sentinel — same reason as {@link DIRTY_WORKTREE_CODE}. */
const MAIN_CHECKOUT_DIRTY_CODE = "MAIN_CHECKOUT_DIRTY"

/**
 * `landTask` merges INTO the base checkout, so a dirty one would entangle the
 * user's work with the landed branch. Never `git stash` instead: the stash
 * stack is shared by every linked worktree of the repo.
 */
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

/** Wire sentinel — same reason as {@link DIRTY_WORKTREE_CODE}. */
export const EMPTY_BRANCH_CODE = "EMPTY_BRANCH"

/** Zero commits ahead of base and a clean (or gone) worktree — the shape of
 *  "worker reported success but delivered nothing", so refuse loudly. */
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

/** Zero commits ahead of base but uncommitted files in the worktree: landing
 *  would silently drop work that was written but never committed. */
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

/** Wire sentinel — same reason as {@link DIRTY_WORKTREE_CODE}. */
export const MISSING_REF_CODE = "MISSING_REF"

/**
 * `<base>..<branch>` does not resolve (branch renamed or deleted outside Rove),
 * so `git rev-list --count` exits non-zero. Unlike {@link EmptyBranchError}
 * ("git counted zero"), this is a broken task record.
 */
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

/** Wire sentinel — same reason as {@link DIRTY_WORKTREE_CODE}; the file list rides in the message. */
const LAND_CONFLICT_CODE = "LAND_CONFLICT"

/** The merge is aborted before the throw, so the base checkout is untouched. */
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

/** Wire sentinel — same reason as {@link DIRTY_WORKTREE_CODE}. */
export const GIT_COMMAND_FAILED_CODE = "GIT_COMMAND_FAILED"

/**
 * A land git command failed for a reason Rove has no policy for (a
 * `pre-commit`/`commit-msg` hook, a broken `commit.gpgsign` key, an unset
 * `user.email`). Surfaces git's stderr rather than misreading the failure as
 * "empty branch" or a {@link LandConflictError} with no files.
 *
 * `hint` names what the caller can still do — for squash, that the staged
 * merge is deliberately left in place to be committed by hand.
 */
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

/**
 * `add --worktree-name` names a directory already in use (live task, dir on
 * disk, or a concurrent create not yet persisted). An ERROR, not a `-v2`
 * suffix: an explicit name exists so the caller can predict the path.
 */
export class WorktreeNameTakenError extends Error {
  constructor(public readonly worktreeName: string) {
    super(
      `${WORKTREE_NAME_TAKEN_CODE}: worktree name '${worktreeName}' is already in use in this repo — pick another, or omit --worktree-name for a generated one`,
    )
    this.name = "WorktreeNameTakenError"
  }
}

const INVALID_WORKTREE_NAME_CODE = "INVALID_WORKTREE_NAME"

/** `add --worktree-name` must be one path segment: a separator or `..` would put
 *  the checkout outside the root every cleanup path is scoped to. */
export class InvalidWorktreeNameError extends Error {
  constructor(public readonly worktreeName: string) {
    super(
      `${INVALID_WORKTREE_NAME_CODE}: worktree name '${worktreeName}' must be a single path segment of letters, digits, '.', '_' or '-' (no '/', no '..', not starting with '.')`,
    )
    this.name = "InvalidWorktreeNameError"
  }
}

export const NOT_A_GIT_REPO_CODE = "NOT_A_GIT_REPO"

/** A child worktree requested from a directory in no git repo: never a silent fallback to a shared directory. */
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

/** A worktree is cut from HEAD, and an unborn HEAD (fresh `git init`) has nothing to cut from. */
export class RepoHasNoCommitsError extends Error {
  constructor(public readonly dir: string) {
    super(`${REPO_HAS_NO_COMMITS_CODE}: ${dir} has no commits yet, so there is no HEAD to cut a worktree from`)
    this.name = "RepoHasNoCommitsError"
  }
}

export const NOT_A_LINKED_REPO_CODE = "NOT_A_LINKED_REPO"

/** `add --isolate-in` names something other than a top-level symlink to an outside git checkout. */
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

/** A child is spawned on the parent's own machine, through local git. */
export class RemoteParentUnsupportedError extends Error {
  constructor(public readonly taskId: string) {
    super(
      `${REMOTE_PARENT_UNSUPPORTED_CODE}: task ${taskId} lives on a remote project — add the child from that machine's rove`,
    )
    this.name = "RemoteParentUnsupportedError"
  }
}

/** Wire codes of a refused `update --parent`; the CLI lifts them off the message as typed `error.code`. */
export type ReparentRefusal =
  | "PARENT_NOT_FOUND"
  | "PARENT_IS_SELF"
  | "PARENT_CYCLE"
  | "TASK_NOT_MOVABLE"
  | typeof REMOTE_PARENT_UNSUPPORTED_CODE

/** A re-parent that would break the task tree. Never worded `task not found`: the wire mapper types that as `TASK_NOT_FOUND`. */
export class ReparentRefusedError extends Error {
  constructor(
    public readonly code: ReparentRefusal,
    detail: string,
  ) {
    super(`${code}: ${detail}`)
    this.name = "ReparentRefusedError"
  }
}

/** Wire codes of a refused `update --project`; the CLI lifts them off the message as typed `error.code`. */
export type MoveRefusal =
  | "TASK_NOT_MOVABLE"
  | "CHILD_NOT_MOVABLE"
  | "SAME_PROJECT"
  | "REMOTE_MOVE_UNSUPPORTED"
  | "HOME_NOT_A_PROJECT"

/** A project move that would orphan a worktree, split a task tree or cross machines. */
export class MoveRefusedError extends Error {
  constructor(
    public readonly code: MoveRefusal,
    detail: string,
  ) {
    super(`${code}: ${detail}`)
    this.name = "MoveRefusedError"
  }
}

/** Wire sentinel — same reason as {@link DIRTY_WORKTREE_CODE}. */
export const TOO_MANY_REPOS_CODE = "TOO_MANY_REPOS"

/** A task may span at most {@link MULTI_REPO_CAP} repos, primary included. */
export class TooManyReposError extends Error {
  constructor(count: number, cap: number) {
    super(`${TOO_MANY_REPOS_CODE}: ${count} repos exceed the cap of ${cap} per task (the first is the primary)`)
    this.name = "TooManyReposError"
  }
}

export const REPO_DUPLICATE_CODE = "REPO_DUPLICATE"

/** The same git root named twice, or an extra equal to the primary. */
export class RepoDuplicateError extends Error {
  constructor(public readonly repo: string) {
    super(`${REPO_DUPLICATE_CODE}: ${repo} is listed more than once (a subdirectory resolves to its repo root)`)
    this.name = "RepoDuplicateError"
  }
}

export const REMOTE_EXTRA_UNSUPPORTED_CODE = "REMOTE_EXTRA_UNSUPPORTED"

/** A multi-repo task is local-only: the primary and every extra must be on this machine. */
export class RemoteExtraUnsupportedError extends Error {
  constructor(public readonly repo: string) {
    super(
      `${REMOTE_EXTRA_UNSUPPORTED_CODE}: ${repo} is a remote project — a task spanning several repos must keep all of them local`,
    )
    this.name = "RemoteExtraUnsupportedError"
  }
}

/** An extra repo that is not a git checkout; names which one (the primary has its own `NOT_A_REPO`). */
export class ExtraRepoNotGitError extends Error {
  constructor(public readonly repo: string) {
    super(
      `${NOT_A_GIT_REPO_CODE}: ${repo} is not a git repository — every repo of a task needs one to cut its worktree and branch from`,
    )
    this.name = "ExtraRepoNotGitError"
  }
}

export const FORK_UNSUPPORTED_CODE = "FORK_UNSUPPORTED"

/**
 * A fork that clones the parent's worktree cannot run here (no clone-capable volume, a dir/multi-repo/remote
 * parent). Nothing is left behind when it is thrown, so callers can fall back to a plain new task.
 */
export class ForkUnsupportedError extends Error {
  constructor(reason: string) {
    super(`${FORK_UNSUPPORTED_CODE}: ${reason}`)
    this.name = "ForkUnsupportedError"
  }
}
