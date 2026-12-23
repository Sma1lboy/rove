import { FILE_PART_MAX_BYTES, readFilePart, readPreviewFile } from "@sma1lboy/rove-client/worktree/file-read.ts"
import {
  worktreeDiff,
  worktreeDiffFile,
  worktreeFiles,
  worktreeRefs,
} from "@sma1lboy/rove-client/worktree/review-read.ts"
import { worktreeTurnDiff, worktreeTurns } from "@sma1lboy/rove-client/worktree/turn-diff.ts"
import { forwardVerb, requireMachine } from "@sma1lboy/rove-core/machines/forward.ts"
import { linkedWorktree } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import type { ApiParams, SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import { F } from "./flags.ts"
import { ApiError, type VerbContext, type VerbSpec } from "./types.ts"

async function taskWorktree(ctx: VerbContext): Promise<{ path: string; owner: string; prBaseRef?: string }> {
  const taskId = ctx.args.require("task-id")
  const { task } = await daemonOf(ctx).request<{ task: SerializedTask }>("task.get", { taskId })
  if (!task.worktreePath) {
    throw new ApiError(`task ${taskId} has no worktree yet`, "NO_WORKTREE", {
      hint: "materialize it first",
      nextCommandArgs: ["api", "ensure-worktree", "--task-id", taskId],
    })
  }
  return { path: task.worktreePath, owner: task.sharesWorkspaceOf ?? task.id, prBaseRef: task.prStatus?.baseRef }
}

type Worktree = Awaited<ReturnType<typeof taskWorktree>>

async function readWorktree<T>(
  ctx: VerbContext,
  verb: string,
  pass: readonly string[],
  here: (wt: Worktree) => T | Promise<T>,
): Promise<T> {
  const wt = await taskWorktree(ctx)
  const there = linkedWorktree(wt.path)
  if (!there) return here(wt)
  const given = pass.flatMap((name) => {
    const value = ctx.args.str(name)
    return value === undefined ? [] : [[name, value] as const]
  })
  const params: ApiParams = { "task-id": there.taskId, ...Object.fromEntries(given) }
  const envelope = await forwardVerb(requireMachine(there.machine), verb, params)
  if (!envelope.ok) {
    throw new ApiError(envelope.error.message, envelope.error.code, envelope.error.data as Record<string, unknown>)
  }
  return envelope.result as T
}

export const REVIEW_VERBS: readonly VerbSpec[] = [
  {
    name: "worktree-files",
    brief: "List a task's worktree files, tracked and untracked.",
    group: "read",
    summary:
      "List a task's worktree files: tracked plus untracked-not-ignored, worktree-relative. Returns { files }. Runs where the worktree lives, so it reads a task on another registered machine too.",
    flags: [F.taskId()],
    handler: (ctx) => readWorktree(ctx, "worktree-files", [], async (wt) => ({ files: await worktreeFiles(wt.path) })),
  },
  {
    name: "worktree-file",
    brief: "Read one previewable file of a task's worktree.",
    group: "read",
    summary:
      "Read one previewable file of a task's worktree for a client to render: markdown, HTML, SVG, PNG/JPEG/GIF/WebP or PDF, plus the CSS, JS and font files (WOFF, WOFF2, TTF, OTF) an HTML page uses, at most 5 MB. Returns { path, mime, size, base64 }. Confined: a worktree-relative path whose real path (symlinks resolved) stays inside the worktree, else BAD_ARGS; any other type is NOT_PREVIEWABLE, a larger file TOO_LARGE. Runs where the worktree lives, so it reads a task on another registered machine too.",
    flags: [
      F.taskId(),
      {
        name: "path",
        type: "string",
        required: true,
        placeholder: "PATH",
        description: "Worktree-relative file path; absolute or `..` paths are refused.",
      },
    ],
    handler: (ctx) =>
      readWorktree(ctx, "worktree-file", ["path"], (wt) => readPreviewFile(wt.path, ctx.args.require("path"))),
  },
  {
    name: "worktree-file-part",
    brief: "Read part of a large file of a task's worktree.",
    group: "read",
    summary:
      "Read one byte range of a file of a task's worktree, for a file too large to read at once: every type `worktree-file` reads, plus video (MP4, M4V, MOV, WebM), audio (MP3, M4A, AAC, WAV, OGG, Opus, FLAC), CSV, TSV, JSON, JSONL and Jupyter notebooks. Returns { path, mime, size, offset, version, base64 }: `size` is the whole file, `base64` the bytes read, fewer than asked at the end and none past it. `version` changes when the file does; start again when two parts differ. Confined like `worktree-file`, and runs where the worktree lives.",
    flags: [
      F.taskId(),
      {
        name: "path",
        type: "string",
        required: true,
        placeholder: "PATH",
        description: "Worktree-relative file path; absolute or `..` paths are refused.",
      },
      { name: "offset", type: "uint", placeholder: "BYTES", description: "First byte to read. Default 0." },
      {
        name: "length",
        type: "int",
        placeholder: "BYTES",
        description: "How many bytes to read, at most and by default 2097152 (2 MB).",
      },
    ],
    handler: (ctx) => {
      const offset = ctx.args.nonNegativeInt("offset")
      const length = ctx.args.int("length")
      return readWorktree(ctx, "worktree-file-part", ["path", "offset", "length"], (wt) =>
        readFilePart(wt.path, ctx.args.require("path"), offset, length),
      )
    },
  },
  {
    name: "worktree-diff",
    brief: "List a task's changed files with line counts.",
    group: "read",
    summary:
      "A task's changed files: committed on its branch against the base (`scope: branch`, PR base first), then uncommitted (`scope: working`). Returns { base, files[{ path, status, added, deleted, scope }] }; `base` is null when none resolves.",
    flags: [F.taskId()],
    handler: (ctx) => readWorktree(ctx, "worktree-diff", [], (wt) => worktreeDiff(wt.path, wt.prBaseRef)),
  },
  {
    name: "worktree-diff-file",
    brief: "Read one changed file's diff or preview.",
    group: "read",
    summary:
      "One changed file's preview in a task's worktree: its uncommitted diff (`--scope working`), its committed diff against the base (`--scope branch`), everything since the base, uncommitted and untracked work included (`--scope task`), or one engine turn from its checkpoints (`--scope turn`, `NO_CHECKPOINT` before the first). Returns the Files pane's preview data (diff hunks, or the file for a code/binary view).",
    flags: [
      F.taskId(),
      {
        name: "path",
        type: "string",
        required: true,
        placeholder: "PATH",
        description: "Worktree-relative file path; absolute or `..` paths are refused.",
      },
      {
        name: "scope",
        type: "enum",
        values: ["branch", "working", "task", "turn"],
        required: true,
        description:
          "`working` = uncommitted changes; `branch` = commits since the base; `task` = commits and uncommitted work since the base; `turn` = the work since the newest checkpoint, or the last turn when nothing changed since.",
      },
      {
        name: "turn",
        type: "int",
        placeholder: "N",
        description:
          "With `--scope turn`: show checkpoint N's turn (against the checkpoint before it) instead of the latest.",
      },
      {
        name: "base",
        type: "string",
        placeholder: "REF",
        description:
          "With `--scope task`: compare against this branch, tag or commit instead of the task's base. Refused (`BAD_REF`) when it is not a commit in the repository.",
      },
      {
        name: "ignore-whitespace",
        type: "bool",
        description: "Diff with `git diff -w`: whitespace-only changes drop out. Off by default.",
      },
    ],
    handler: (ctx) =>
      readWorktree(ctx, "worktree-diff-file", ["path", "scope", "base", "turn", "ignore-whitespace"], (wt) => {
        const asked = ctx.args.require("scope")
        const ignoreWhitespace = ctx.args.bool("ignore-whitespace") === true
        if (asked === "turn") {
          const turn = ctx.args.int("turn")
          return worktreeTurnDiff(wt.path, wt.owner, ctx.args.require("path"), {
            ignoreWhitespace,
            ...(turn !== undefined ? { turn } : {}),
          })
        }
        const scope = asked === "branch" || asked === "task" ? asked : "working"
        return worktreeDiffFile(wt.path, ctx.args.require("path"), scope, wt.prBaseRef, {
          ignoreWhitespace,
          ...(ctx.args.str("base") ? { base: ctx.args.str("base") as string } : {}),
        })
      }),
  },
  {
    name: "worktree-refs",
    brief: "List the refs and checkpoints a task's diff can be compared against.",
    group: "read",
    summary:
      "What a task's diff can be compared against: its repository's local branches, remote branches and tags, plus the worktree branch's recent commits and the session's turn checkpoints. Returns { branches, remotes, tags, commits[{ sha, subject }], turns[{ n, at }] }.",
    flags: [F.taskId()],
    handler: (ctx) =>
      readWorktree(ctx, "worktree-refs", [], async (wt) => ({
        ...(await worktreeRefs(wt.path)),
        turns: await worktreeTurns(wt.path, wt.owner),
      })),
  },
]
