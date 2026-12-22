import { simpleRpc } from "../handlers/handler-helpers.ts"
import { adopt, removeTaskWorktree } from "../handlers/task/handlers-lifecycle.ts"
import { checkpoint, checkpointList, rewind } from "../handlers/worktree/handlers-checkpoint.ts"
import { SPOTLIGHT_VERB } from "../handlers/worktree/handlers-spotlight.ts"
import { WORKTREE_RECLAIM_VERB } from "../handlers/worktree/handlers-worktree-reclaim.ts"
import { WORKTREE_USAGE_VERB } from "../handlers/worktree/handlers-worktree-usage.ts"
import { F } from "./flags.ts"
import type { VerbSpec } from "./types.ts"

export const WORKTREE_VERBS: readonly VerbSpec[] = [
  {
    name: "ensure-worktree",
    group: "worktree",
    summary: "Materialize a task's git worktree on disk now (without starting an engine). Returns { worktreePath }.",
    flags: [F.taskId()],
    handler: (ctx) => simpleRpc(ctx, "task.ensureWorktree", { taskId: ctx.args.require("task-id") }),
  },
  {
    name: "remove-worktree",
    brief: "Remove a task's worktree directory, keeping the task and its branch.",
    group: "worktree",
    summary:
      "Remove a task's git worktree directory, keeping the TASK and its BRANCH — the inverse of ensure-worktree, which can materialize it again. Same path as the Worktrees page's delete: the session is torn down first, a dirty tree is refused without --force, and every forced removal takes a salvage snapshot into refs/rove/salvage/<branch>-<stamp>. Refuses the project's own checkout (BASE_CHECKOUT) and the worktree the caller is running from (CALLER_WORKTREE). Use `delete` instead to end the task itself. Returns { worktreePath, branch, removed, residue? }.",
    flags: [
      F.taskId(),
      {
        name: "force",
        type: "bool",
        description:
          "Remove even with uncommitted changes (a salvage snapshot is taken first). Never deletes the branch.",
      },
    ],
    handler: removeTaskWorktree,
  },
  {
    name: "checkpoint-list",
    brief: "List a task's checkpoints, the undo points of its worktree.",
    group: "worktree",
    summary:
      "List a task's checkpoints — file-only undo points of its worktree, taken automatically when an engine turn completes (and by `checkpoint`). Newest last. Managed tasks only (not a project's main checkout or a dir task). Checkpoints belong to the workspace owner: a child sharing its parent's directory (`add --no-worktree`) lists its owner's, and `workspaceTaskId` names whose. Returns { taskId, workspaceTaskId, checkpoints: [{ n, ref, commit, tree, at, tabId? }] }; each is the git ref refs/rove/checkpoints/<workspaceTaskId>/<n>, so `git diff <ref>` works too.",
    flags: [F.taskId()],
    handler: checkpointList,
  },
  {
    name: "checkpoint",
    brief: "Snapshot a task's worktree now.",
    group: "worktree",
    summary:
      "Snapshot a task's worktree now (tracked edits and untracked files, minus gitignored ones) as the next checkpoint, under the workspace owner's id for a shared child. Never touches the branch, HEAD or index. Skipped when the tree equals the latest checkpoint. The newest 100 per workspace are kept. Returns { taskId, workspaceTaskId, created, checkpoint, uncaptured? } — `uncaptured` names nested repos/submodules whose contents are not captured.",
    flags: [F.taskId()],
    handler: checkpoint,
  },
  {
    name: "rewind",
    brief: "Restore a task's worktree files to a checkpoint.",
    group: "worktree",
    summary:
      "Restore a task's worktree files to checkpoint N of its workspace owner (`workspaceTaskId`; a shared child acts on its owner's history) — files only: the branch, HEAD and the conversation are not rewound, and the index is reset to HEAD. The current state is checkpointed first, so a rewind is undoable: `rewind --to <undo.n>` goes back. Files created after N are deleted, files deleted since are restored, gitignored files are left alone. Refused with TASK_BUSY while any engine sharing the workspace (owner or child) is mid-turn or waiting on you, unless --force. Returns { taskId, workspaceTaskId, target, undo, uncaptured }.",
    flags: [
      F.taskId(),
      {
        name: "to",
        type: "int",
        required: true,
        placeholder: "N",
        description: "Checkpoint number to restore (from `checkpoint-list`).",
      },
      {
        name: "force",
        type: "bool",
        description: "Rewind even while the engine is running or waiting on permission.",
      },
    ],
    handler: rewind,
  },
  {
    name: "export-branch",
    brief: "Copy a sandboxed task's branch into the host repo.",
    group: "worktree",
    summary:
      "Copy a layerfs task's git branch out of its sandbox into the host repo as the same branch name (a `git bundle` of the commits past where the task started, fetched without force). Commit inside the task first: only commits travel. Land, push or open a PR from the host repo afterwards. Refused with EXPORT_UNSUPPORTED for any other backend, whose branch is already in the repo. Returns { taskId, workspaceTaskId, branch, commit }.",
    flags: [F.taskId()],
    handler: async (ctx) => {
      const taskId = ctx.args.require("task-id")
      return { taskId, ...((await simpleRpc(ctx, "task.exportBranch", { taskId })) as object) }
    },
  },
  WORKTREE_USAGE_VERB,
  WORKTREE_RECLAIM_VERB,
  SPOTLIGHT_VERB,
  {
    name: "discover-adoptable",
    group: "worktree",
    summary: "List existing git worktrees in a repo not yet tracked as Rove tasks. Returns { worktrees }.",
    flags: [F.repo()],
    handler: (ctx) => simpleRpc(ctx, "worktree.discoverAdoptable", { repo: ctx.args.requireRepo("repo") }),
  },
  {
    name: "adopt",
    group: "worktree",
    summary: "Import an existing git worktree as a Rove task. Returns { task }.",
    flags: [
      F.repo(),
      {
        name: "worktree",
        type: "string",
        required: true,
        placeholder: "PATH",
        description: "Path of the worktree to adopt.",
      },
      { name: "branch", type: "string", placeholder: "B", description: "Branch override (else the worktree's own)." },
      F.command(),
      F.title(),
    ],
    handler: adopt,
  },
]
