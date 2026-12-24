import { archiveTask, deleteTask, land, unarchiveTask } from "../handlers/task/handlers-lifecycle.ts"
import { sync } from "../handlers/task/handlers-sync.ts"
import { F } from "./flags.ts"
import type { VerbSpec } from "./types.ts"

export const LIFECYCLE_VERBS: readonly VerbSpec[] = [
  {
    name: "land",
    group: "lifecycle",
    summary:
      "Merge a task's branch back into its base repo's current branch. Refuses a dirty base checkout, a branch that no longer resolves in the base repo (MISSING_REF — renamed or deleted outside Rove), and a branch with zero commits ahead of the base (EMPTY_BRANCH; EMPTY_BRANCH_DIRTY_WORKTREE with a send-back recovery path when the worktree still holds the uncommitted work). On conflict, aborts and returns the conflicted files (resolve by hand). Returns { landedOn, commit }. A MULTI-REPO task (`add --repo A --repo B`) lands every repo into its own base, in picked order: every repo is probed first and nothing is merged if any refuses; the run stops at the first conflict, leaving earlier repos landed; re-run `land` to resume (a repo already merged reads as `skipped`). Worktrees are removed only once every repo has landed. Its result adds `.repos[]` ({ name, status: landed|skipped|conflict|refused|failed|pending, landedOn, ahead, commit, error?, code? }); a stop is the usual error (LAND_CONFLICT, MAIN_CHECKOUT_DIRTY, …) carrying `.repos[]` and `.failedRepo`. A task whose worktree is on ANOTHER MACHINE is not merged: its branch is pushed from there and a pull request opened. Returns { branch, pushed, pr, prError?, machine }; the merge flags are BAD_FLAG and --verify is VERIFY_UNSUPPORTED.",
    flags: [
      F.taskId(),
      {
        name: "verify",
        type: "bool",
        description:
          "Before landing a clean local single-repo branch, run verify --if-risky --repair against the current destination. BLOCK stops the merge. Ignored with --dry-run.",
      },
      {
        name: "dry-run",
        type: "bool",
        description:
          "Report whether the land would proceed, and write nothing. Returns { branch, landedOn, ahead?, baseDirty?, landed?, refusal?, dirtyFiles?, baseDir, prs } — `landedOn` is the base checkout's CURRENT branch (the merge destination), `ahead` the commits that would land, `landed` true when the branch was already merged there and has nothing new, and `refusal` one of DETACHED_HEAD, UNREADABLE_BASE, UNBORN_BASE, SAME_BRANCH, MAIN_CHECKOUT_DIRTY, MISSING_REF, EMPTY_BRANCH, EMPTY_BRANCH_DIRTY_WORKTREE when the land would be refused. `prs` lists each pull request GitHub has for the branch as { state: open | merged | unread, number?, base?, newCommits? }; landing does not close an open one. Ignores --strategy/--delete-branch/--remove-worktree.",
      },
      {
        name: "strategy",
        type: "enum",
        values: ["merge", "squash"],
        default: "merge",
        description: "merge (--no-ff) or squash into one commit.",
      },
      {
        name: "delete-branch",
        type: "bool",
        description:
          "Delete the task's branch after a successful land. Uses `git branch -D`, which drops the branch's reflog too; with --strategy squash the base's new commit does not reach the branch's own commits, so Rove first anchors the tip at refs/rove/salvage/<branch>-<stamp> and returns it as `branchAnchor`. Requires the worktree to be gone: git refuses to delete a branch a live worktree has checked out, so a land that kept the worktree keeps the branch too and says so in `branchKept`.",
      },
      {
        name: "remove-worktree",
        type: "bool",
        default: "true",
        description:
          "Remove the task's worktree after a successful land (default; the branch always stays). Pass --remove-worktree=false to keep it. Dirty worktrees, the base checkout, and the caller's own worktree are refused — the outcome is reported in the result's `worktree` field, never thrown.",
      },
      {
        name: "repo",
        type: "string",
        placeholder: "NAME",
        description:
          "Multi-repo task: land (or, with --dry-run, probe) only this repo, named as in `.task.extraRepos[].name` (the primary's name is its directory name). UNKNOWN_REPO otherwise.",
      },
    ],
    handler: land,
  },
  {
    name: "sync",
    brief: "Merge the base branch into a task's worktree.",
    group: "lifecycle",
    summary:
      "Merge the base branch INTO a task's worktree (the inverse of `land`; the sidebar's ↓N drift). Refuses a dirty worktree (SYNC_WORKTREE_DIRTY — commit first, never stash); a conflict is left IN PLACE in the worktree for you to resolve (SYNC_CONFLICT lists the files). Returns { baseRef, alreadyCurrent }. A multi-repo task syncs EVERY repo against its own base and carries `.repos[]` ({ name, ok, baseRef?, alreadyCurrent?, error?, code? }); one repo's conflict does not stop the others, and is raised as the error after all ran. A task whose worktree is on another machine is synced there, and the result adds `.machine`.",
    flags: [
      F.taskId(),
      {
        name: "repo",
        type: "string",
        placeholder: "NAME",
        description: "Multi-repo task: sync only this repo (`.task.extraRepos[].name`; UNKNOWN_REPO otherwise).",
      },
    ],
    handler: sync,
  },
  {
    name: "delete",
    brief: "Remove a task and its worktree.",
    group: "lifecycle",
    summary:
      "Remove a task and its worktree; the git branch stays unless --delete-branch. Needs --force on a dirty worktree. Returns { queued } — removal itself runs asynchronously in the background; add --wait for the resolved outcome. With --delete-branch / --delete-remote the reply also carries `branch` — { branch, deleted, keptReason?, remote? } — so `the branch went with it` is a fact you read rather than an assumption. Pass --task-ids a,b,c or --group instead of --task-id to delete many tasks concurrently in one call: all targets queue in parallel (and with --wait, resolve in parallel) and return { groupId?, count, failures, results }, recording any per-task refusal rather than aborting the rest. CHILDREN (tasks nested under it by `add`): by default the task's children are promoted — they keep running, re-parented to the deleted task's own parent (or top level); --cascade deletes the whole subtree instead, each worktree still passing the dirty gate before ANY of it is queued. A directory more than one task runs in (an owner and its shared children) is removed only with its last task; deleting a shared child never touches the directory, and an owner leaving hands the directory to a remaining child.",
    flags: [
      F.taskId(false),
      F.taskIds("Comma-separated task ids to delete concurrently. Mutually exclusive with --task-id and --group."),
      {
        name: "group",
        type: "string",
        placeholder: "GROUPID",
        description:
          "Delete every task of one fan-out round (the `groupId` that `add --count` returns, the same selector `collect --group` takes). Mutually exclusive with --task-id and --task-ids.",
      },
      {
        name: "cascade",
        type: "bool",
        description:
          "Also delete every descendant of the task (its child tasks, recursively). Default: children are promoted instead. The reply lists the ids as `deleted`.",
      },
      {
        name: "force",
        type: "bool",
        description: "Delete even with uncommitted changes (never implies --delete-branch).",
      },
      {
        name: "delete-branch",
        type: "bool",
        description:
          "Also delete the task's LOCAL git branch (default: keep it). The outcome is reported in the result's `branch` field — `{ deleted, keptReason? }` — because git legitimately refuses (unmerged work, a sibling worktree holding the branch) and that refusal used to reach daemon.log and nowhere a caller could read it. Implies --wait: a branch verdict read before the worktree is gone describes the worktree, not the branch.",
      },
      {
        name: "delete-remote",
        type: "bool",
        description:
          "Also `git push --delete` the branch on its remote (its own `branch.<name>.remote`, else origin). A SEPARATE opt-in that --delete-branch never implies: a local branch is recoverable from any clone that still has it, a remote one is recoverable by nobody and its deletion closes any open PR. Reported in `branch.remote` — `{ name, deleted, error? }`. Implies --wait.",
      },
      {
        name: "wait",
        type: "bool",
        description:
          "Follow the background removal and report its OUTCOME (removed / failed / pending) instead of returning as soon as it is queued.",
      },
    ],
    handler: deleteTask,
  },
  {
    name: "archive",
    brief: "Hide a task from the sidebar and `list`, and end its sessions.",
    group: "lifecycle",
    summary:
      "Hide a task from the sidebar and the default `list`, and end its sessions: every engine and shell process of the task is stopped, while the worktree, branch, transcript and each tab's conversation stay, so after `unarchive` a tab reopens the conversation it had. `get-task` and `delete` keep working on it by id, while `send`, `tab-new`, `tab-split` and `tab-revive` are refused with TASK_ARCHIVED until it is unarchived. Applies to the task and every descendant (its child tasks, recursively) together; --promote-children archives the task alone and moves its children up one level, where they keep running. Refused with TASK_BUSY while a task in the subtree is working, waiting on you, holding a queued prompt or running a background command — pass --force to stop it and archive anyway. Undo with `unarchive`; `list --archived` finds archived tasks. Returns { taskId, archived, ids, changed } — `ids` is every task hidden, `changed` leaves out those that were archived before this call; give it to `unarchive --only` for an exact undo. With --promote-children the reply also has `promoted`, the children it moved up, for `unarchive --adopt`. Pass --task-ids a,b,c or --group instead of --task-id to archive many tasks concurrently in one call: returns { groupId?, archived: true, count, failures, results }.",
    flags: [
      F.taskId(false),
      F.taskIds("Comma-separated task ids to archive concurrently. Mutually exclusive with --task-id and --group."),
      {
        name: "group",
        type: "string",
        placeholder: "GROUPID",
        description:
          "Archive every task of one fan-out round (the `groupId` that `add --count` returns). Mutually exclusive with --task-id and --task-ids.",
      },
      {
        name: "force",
        type: "bool",
        description:
          "Archive even though a task in the subtree is working, waiting on you, holding a queued prompt or running a background command; it is stopped.",
      },
      {
        name: "dry-run",
        type: "bool",
        description:
          "Archive nothing. Returns { tasks: [{ taskId, live, blocked?, lost? }] } for the task and its descendants that are not archived yet: how many terminals would stop, what would refuse it (`working`, `waiting`, `queued`, `background`, or `unknown` when that could not be read), and `lost` when a running engine has no conversation it could reopen afterwards.",
      },
      {
        name: "promote-children",
        type: "bool",
        description:
          "Archive only this task: its children are re-parented to its own parent (or top level) and keep running. Default: they are archived with it.",
      },
    ],
    handler: archiveTask,
  },
  {
    name: "unarchive",
    group: "lifecycle",
    summary:
      "Bring an archived task back into the sidebar and `list`, together with its archived descendants. A child unarchived on its own while its parent is still archived shows as a top-level row until the parent returns. Returns { taskId, archived: false, ids, changed }. Pass --task-ids a,b,c or --group instead of --task-id to unarchive many tasks concurrently in one call: returns { groupId?, archived: false, count, failures, results }.",
    flags: [
      F.taskId(false),
      F.taskIds("Comma-separated task ids to unarchive concurrently. Mutually exclusive with --task-id and --group."),
      {
        name: "group",
        type: "string",
        placeholder: "GROUPID",
        description:
          "Unarchive every task of one fan-out round (the `groupId` that `add --count` returns). Mutually exclusive with --task-id and --task-ids.",
      },
      {
        name: "only",
        type: "string",
        placeholder: "ID,ID",
        description:
          "Bring back only these of the task and its descendants (the `changed` list `archive` returned), leaving children that were archived earlier where they are. Default: all of them.",
      },
      {
        name: "adopt",
        type: "string",
        placeholder: "ID,ID",
        description:
          "Put these sessions back under the task (the `promoted` list `archive --promote-children` returned). One that was moved to another parent or project since stays where it is, and so do all of them once the daemon has restarted.",
      },
    ],
    handler: unarchiveTask,
  },
]
