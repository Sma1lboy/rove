import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { LOCAL_MACHINE, requireMachine, routeTarget } from "@sma1lboy/rove-core/machines/forward.ts"
import { localMoveHost, machineMoveHost } from "@sma1lboy/rove-core/machines/session-move-hosts.ts"
import { moveSession } from "@sma1lboy/rove-core/machines/session-move.ts"
import { upgradeMachine } from "@sma1lboy/rove-core/machines/upgrade.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import { F } from "./flags.ts"
import { ApiError, type VerbSpec } from "./types.ts"

export const MACHINE_UPDATE_VERB: VerbSpec = {
  name: "machine-update",
  brief: "Update Rove on a registered machine.",
  group: "edit",
  summary:
    "Update Rove on a registered machine, from here: that machine installs the newest build of THIS machine's release channel and restarts its own daemon. Its sessions keep running; anything its daemon was doing is cut off. Returns { alias, from, to, changed }. Takes --to, not --machine, because the verb itself runs here. Can take minutes.",
  flags: [
    {
      name: "to",
      type: "string",
      required: true,
      placeholder: "ALIAS",
      description: "The registered machine to update.",
    },
  ],
  handler: async (ctx) => {
    if (ctx.caller.forwarded) {
      throw new ApiError(
        "machine-update only runs on the machine that registered the target",
        "MACHINE_UPDATE_FORWARDED",
      )
    }
    const entry = requireMachine(ctx.args.require("to"))
    try {
      return await upgradeMachine(entry)
    } catch (err) {
      throw new ApiError(errorMessage(err), "MACHINE_UPDATE_FAILED", { machine: entry.alias })
    }
  },
}

export const SESSION_MOVE_VERB: VerbSpec = {
  name: "session-move",
  brief: "Move a stopped task to another machine.",
  group: "lifecycle",
  summary:
    "Move a stopped managed single-repo task to another machine (`--to <alias>` or `--to local`), from here: its branch commits travel as a git bundle, its uncommitted and untracked files as a snapshot replayed as uncommitted edits, and its engine transcript is copied when the engine says where it keeps one (else `transcriptMoved: false` with `transcriptNote`; the move still happens). The target task is a new row on that machine on the same branch; with a transcript its tab-1 resumes the conversation (`tab-revive`, in `nextCommandArgs`). The source task stays unless --delete-source, which deletes it (branch kept) only after the target matches it (HEAD and changed-file count). Refused: TASK_RUNNING (an engine is running: stop it or wait), TASK_STATE_UNKNOWN, MULTI_REPO_UNSUPPORTED, TASK_NOT_MOVABLE (no own worktree), NOT_A_GIT_REPO, DETACHED_HEAD, SAME_MACHINE, UNKNOWN_MACHINE, NO_REMOTE_CHECKOUT (target has no checkout: clone it or pass --target-repo), BRANCH_EXISTS (target repo already has the branch), BUNDLE_BASE_MISSING. A failure after the target task was made deletes that target task and leaves the source untouched. Returns { dryRun, from, to, branch, head, commits, changedFiles, transcriptFound, transcriptMoved?, targetTaskId?, targetWorktree?, sourceDeleted? }. Takes --to, not --machine, because the verb itself runs here.",
  flags: [
    F.taskId(),
    {
      name: "to",
      type: "string",
      required: true,
      placeholder: "ALIAS",
      description: "Target machine alias, or `local`.",
    },
    {
      name: "target-repo",
      type: "string",
      placeholder: "PATH",
      description: "The repo's checkout on the target (else matched there by origin and root commit).",
    },
    { name: "dry-run", type: "bool", description: "Only check and report what would move." },
    {
      name: "delete-source",
      type: "bool",
      description: "Delete the source task (branch kept) once the target task is made and verified.",
    },
  ],
  handler: async (ctx) => {
    if (ctx.caller.forwarded) {
      throw new ApiError("session-move only runs on the machine that registered both ends", "SESSION_MOVE_FORWARDED")
    }
    const daemon = daemonOf(ctx)
    const taskId = ctx.args.require("task-id")
    const to = ctx.args.require("to")
    const source = await routeTarget({
      taskId,
      isLocalTask: (id) =>
        daemon.request("task.get", { taskId: id }).then(
          () => true,
          () => false,
        ),
    })
    const hostOf = (alias: string | null) =>
      alias === null || alias === LOCAL_MACHINE ? localMoveHost(daemon) : machineMoveHost(requireMachine(alias))
    const targetRepo = ctx.args.str("target-repo")
    return moveSession({
      taskId,
      from: hostOf(source?.alias ?? null),
      to: hostOf(to),
      ...(targetRepo ? { targetRepo } : {}),
      dryRun: ctx.args.bool("dry-run") === true,
      deleteSource: ctx.args.bool("delete-source") === true,
    })
  },
}
