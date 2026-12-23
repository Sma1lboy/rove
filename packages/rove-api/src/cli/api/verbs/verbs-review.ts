import { readFilePart } from "@sma1lboy/rove-client/worktree/file-part.ts"
import { readPreviewFile } from "@sma1lboy/rove-client/worktree/file-read.ts"
import { readFileText, stagedText, writeFilePart, writeFileText } from "@sma1lboy/rove-client/worktree/file-text.ts"
import {
  limitedDiff,
  limitedFiles,
  limitedFolder,
  limitedHits,
  limitedPreview,
} from "@sma1lboy/rove-client/worktree/limited-review.ts"
import {
  worktreeDiff,
  worktreeDiffFile,
  worktreeFiles,
  worktreeRefs,
} from "@sma1lboy/rove-client/worktree/review-read.ts"
import { worktreeTurnDiff, worktreeTurns } from "@sma1lboy/rove-client/worktree/turn-diff.ts"
import { forwardVerb, requireMachine } from "@sma1lboy/rove-core/machines/forward.ts"
import { linkedWorktree } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { existingFolder, listFolder } from "@sma1lboy/rove-core/worktree/folder.ts"
import { type OnBatch, searchText, searchTextOnce } from "@sma1lboy/rove-core/worktree/text-search.ts"
import {
  type ApiParams,
  INSIDE_WORKTREE,
  type SerializedTask,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { TEXT_ENCODINGS, type TextEncoding } from "@sma1lboy/rove-daemon/text-encoding.ts"
import type { TextWrite } from "@sma1lboy/rove-daemon/text-file.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import { type ResolvedFiles, refuseFilesOutside, within } from "../runtime/file-limit.ts"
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

const limited = (ctx: VerbContext): boolean => ctx.caller.insideWorktree !== undefined

type Worktree = Awaited<ReturnType<typeof taskWorktree>>

async function readWorktree<T>(
  ctx: VerbContext,
  verb: string,
  pass: readonly string[],
  here: (wt: Worktree, resolved: ResolvedFiles) => T | Promise<T>,
  watch: Pick<VerbContext, "signal" | "progress"> = {},
): Promise<T> {
  const wt = await taskWorktree(ctx)
  const there = linkedWorktree(wt.path)
  const limit = ctx.caller.insideWorktree
  if (!there) return within(limit, async () => here(wt, await refuseFilesOutside(ctx, wt.path)))
  const given = pass.flatMap((name) => {
    const value = ctx.args.raw(name)
    return value === undefined ? [] : [[name, value] as const]
  })
  const params: ApiParams = { "task-id": there.taskId, ...Object.fromEntries(given) }
  const passed = limit === undefined ? params : { ...params, [INSIDE_WORKTREE]: limit }
  const envelope = await forwardVerb(requireMachine(there.machine), verb, passed, undefined, watch)
  if (!envelope.ok) {
    const { message, code, ...data } = envelope.error
    throw new ApiError(message, code, data)
  }
  return envelope.result as T
}

const TEXT_PATH = {
  name: "path",
  type: "string",
  required: true,
  placeholder: "PATH",
  description: "The file: relative to the worktree, or absolute.",
  file: true,
} as const

const ENCODING = {
  name: "encoding",
  type: "enum",
  values: TEXT_ENCODINGS,
} as const

export const REVIEW_VERBS: readonly VerbSpec[] = [
  {
    name: "worktree-files",
    readsWorktree: true,
    brief: "List a task's worktree files, tracked and untracked.",
    group: "read",
    summary:
      "List a task's worktree files: tracked plus untracked-not-ignored, worktree-relative. Returns { files }. `--ignored` lists the Git-ignored files instead, without `node_modules` and tool caches such as `.next`, at most 50,000. With `--dir` it lists that one folder instead, not what is under it, and returns { dir, files }: names, a folder's ending in `/`. Runs where the worktree lives, so it reads a task on another registered machine too.",
    flags: [
      F.taskId(),
      {
        name: "dir",
        type: "string",
        file: "folder",
        placeholder: "PATH",
        description: "List this folder only: absolute, `~/…`, or relative to the worktree.",
      },
      { name: "ignored", type: "bool", description: "List the files Git ignores instead." },
    ],
    handler: (ctx) =>
      readWorktree(ctx, "worktree-files", ["dir", "ignored"], async (wt, resolved) => {
        const dir = ctx.args.str("dir")
        if (dir === undefined) {
          const ignored = ctx.args.bool("ignored") === true
          return { files: await (limited(ctx) ? limitedFiles : worktreeFiles)(wt.path, ignored) }
        }
        const real = resolved.get(dir)
        return real === undefined ? listFolder(wt.path, dir) : limitedFolder(wt.path, dir, real ?? dir)
      }),
  },
  {
    name: "worktree-file",
    brief: "Read one previewable file of a task's worktree.",
    group: "read",
    summary:
      "Read one previewable file on the computer a task's worktree is on, for a client to render: markdown, Mermaid (`.mmd`, `.mermaid`), HTML, SVG, PNG/JPEG/GIF/WebP or PDF, plus the CSS, JS and font files (WOFF, WOFF2, TTF, OTF) an HTML page uses, at most 5 MB. Returns { path, mime, size, version, base64 }. A path is relative to the worktree or absolute; any other type is NOT_PREVIEWABLE, a larger file TOO_LARGE (read it with `worktree-file-part`). Runs where the worktree lives, so it reads a task on another registered machine too.",
    flags: [
      F.taskId(),
      {
        name: "path",
        type: "string",
        required: true,
        file: true,
        placeholder: "PATH",
        description: "File path, absolute or relative to the worktree.",
      },
    ],
    handler: (ctx) =>
      readWorktree(ctx, "worktree-file", ["path"], (wt, resolved) => {
        const path = ctx.args.require("path")
        return readPreviewFile(wt.path, path, resolved.get(path))
      }),
  },
  {
    name: "worktree-file-part",
    brief: "Read part of a file, however large, on the task's computer.",
    group: "read",
    summary:
      "Read one byte range of any file you can read on the computer a task's worktree is on, for a file too large to read at once. Returns { path, mime, size, offset, version, base64 }: `size` is the whole file, `base64` the bytes read, fewer than asked at the end and none past it. `version` changes when the file does; start again when two parts differ. A path is relative to the worktree or absolute.",
    flags: [
      F.taskId(),
      {
        name: "path",
        type: "string",
        required: true,
        file: true,
        placeholder: "PATH",
        description: "File path, absolute or relative to the worktree.",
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
      return readWorktree(ctx, "worktree-file-part", ["path", "offset", "length"], (wt, resolved) => {
        const path = ctx.args.require("path")
        return readFilePart(wt.path, path, offset, length, resolved.get(path))
      })
    },
  },
  {
    name: "worktree-search",
    readsWorktree: true,
    brief: "Search the text of a task's worktree files.",
    group: "read",
    summary:
      "Search the text of a task's worktree files, tracked and untracked, leaving out gitignored and binary files. Returns { files[{ path, hits[{ line, text, ranges }], more? }], matches, fileCount, truncated?, timedOut?, tooLarge?, dir? }: a file keeps its first 100 matching lines and counts the rest in `more`; the whole search stops at 2,000 lines or 30 seconds. `tooLarge` counts the files over 128 MB, which are not searched. A long line is cut around its match; `ranges` are the matched [start, end) columns of `text`. Runs where the worktree lives, so it searches a task on another registered machine too.",
    flags: [
      F.taskId(),
      {
        name: "query",
        type: "string",
        required: true,
        placeholder: "TEXT",
        description: "One line of text to find, or a regular expression with `--regex`.",
      },
      { name: "match-case", type: "bool", description: "Match upper and lower case as typed. Off by default." },
      { name: "whole-word", type: "bool", description: "Match only whole words." },
      {
        name: "regex",
        type: "bool",
        description: "Read the query as a Perl-compatible regular expression; a broken one is `BAD_PATTERN`.",
      },
      {
        name: "dir",
        type: "string",
        file: "folder",
        placeholder: "PATH",
        description:
          "Search this folder instead of the worktree: absolute, `~/…`, or relative to the worktree. Paths in the result are relative to it, and `dir` is its full path.",
      },
    ],
    handler: (ctx) =>
      readWorktree(
        ctx,
        "worktree-search",
        ["query", "match-case", "whole-word", "regex", "dir"],
        async (wt, resolved) => {
          const typed = ctx.args.str("dir")
          const dir = typed === undefined ? undefined : await existingFolder(wt.path, typed)
          const opts = {
            ...(dir ? { dir } : {}),
            query: ctx.args.require("query"),
            matchCase: ctx.args.bool("match-case") === true,
            wholeWord: ctx.args.bool("whole-word") === true,
            regex: ctx.args.bool("regex") === true,
          }
          const send: OnBatch | undefined = limited(ctx) ? undefined : ctx.progress
          const hits = send
            ? { found: [], end: await searchText(wt.path, opts, send, ctx.signal) }
            : await searchTextOnce(wt.path, opts, ctx.signal)
          const real = typed === undefined ? undefined : (resolved.get(typed) ?? undefined)
          const { found, end } = limited(ctx) ? await limitedHits(wt.path, real, hits) : hits
          const { files: fileCount, ...totals } = end
          return { files: found, fileCount, ...totals, ...(dir ? { dir } : {}) }
        },
        limited(ctx) ? { signal: ctx.signal } : ctx,
      ),
  },
  {
    name: "worktree-text",
    brief: "Read a text file with the version a save needs.",
    group: "read",
    summary:
      "Read one text file for editing. Returns { path, file }: `file` is null when there is no such file, `unchanged` when it still has the `--known` version, else { text, rev, readOnly? }. `readOnly` is `binary`, `too-large` (over 4 MB, or 50 MB with `--from`) or `encoding` (not UTF-8, or not exactly text in `--encoding`), and then `text` is empty. With `--from 0` a long text comes in parts: while a reply has `more`, ask again from the characters you have, and start over when `rev` differs. Pass `rev` to `worktree-write --base`. Runs where the worktree lives.",
    flags: [
      F.taskId(),
      TEXT_PATH,
      {
        name: "known",
        type: "string",
        placeholder: "REV",
        description: "The `rev` you already have, or, after the first part, the `rev` whose next part you want.",
      },
      {
        name: "from",
        type: "uint",
        placeholder: "CHARS",
        description:
          "Read in parts, from this character on. UTF-16 with a byte order mark is then recognized too, and `encoding` in the reply names it.",
      },
      {
        ...ENCODING,
        description:
          "Read the file in this encoding, with `--from` only when it is not UTF-8. It opens only if saving would give the same bytes.",
      },
    ],
    handler: (ctx) =>
      readWorktree(ctx, "worktree-text", ["path", "known", "from", "encoding"], (wt, resolved) => {
        const path = ctx.args.require("path")
        const how = {
          known: ctx.args.str("known"),
          from: ctx.args.nonNegativeInt("from"),
          encoding: ctx.args.enumOf<TextEncoding>("encoding"),
        }
        return readFileText(wt.path, path, how, resolved.get(path))
      }),
  },
  {
    name: "worktree-write",
    brief: "Save a text file unless it changed on disk.",
    group: "edit",
    summary:
      "Save one text file, up to 50 MB. Writes only when the file still has the `--base` version from `worktree-text`, or, without `--base`, when there is no such file. Returns { rev }, or { conflict } with what is on disk now (null when it was deleted) and nothing written; `kept` beside it names a copy of one more change that came in at that moment. A file that is not text is refused (`FILE_NOT_TEXT`). Text is stored as given, line endings included, as UTF-8 or in `--encoding`; a character that encoding lacks is refused (`NOT_IN_ENCODING`) before anything is written. A long text can come in parts from one connected client: `--more` keeps a part in memory for five minutes and returns { staged }, and the call without `--more` saves them all at once. Permissions stay, and `locked` in the reply says the file was read-only and still is. A link's target is what changes. Runs where the worktree lives.",
    flags: [
      F.taskId(),
      TEXT_PATH,
      {
        name: "text",
        type: "string",
        required: true,
        emptyOk: true,
        placeholder: "TEXT",
        description: "The whole new content, or its next part.",
      },
      { name: "more", type: "bool", description: "More parts follow: write nothing yet." },
      { name: "staged", type: "string", placeholder: "ID", description: "The parts sent before this one." },
      { name: "offset", type: "uint", placeholder: "CHARS", description: "How many characters were sent before." },
      { ...ENCODING, description: "Save in this encoding instead of UTF-8: the one the file was read in." },
      { name: "base", type: "string", placeholder: "REV", description: "The `rev` this edit started from." },
      { name: "force", type: "bool", description: "Not needed any more: read-only files are saved without it." },
    ],
    handler: (ctx) =>
      readWorktree<TextWrite | { staged: string }>(
        ctx,
        "worktree-write",
        ["path", "text", "base", "more", "staged", "offset", "encoding"],
        async (wt) => {
          const path = ctx.args.require("path")
          const part = ctx.args.raw("text") ?? ""
          const staged = ctx.args.str("staged")
          const offset = ctx.args.nonNegativeInt("offset") ?? 0
          if (ctx.args.bool("more")) return writeFilePart(wt.path, path, part, { staged, offset })
          const text = staged === undefined ? part : await stagedText(wt.path, path, staged, offset, part)
          return writeFileText(wt.path, path, text, ctx.args.str("base") ?? null, {
            insideOnly: limited(ctx),
            encoding: ctx.args.enumOf<TextEncoding>("encoding"),
          })
        },
      ),
  },
  {
    name: "worktree-diff",
    readsWorktree: true,
    brief: "List a task's changed files with line counts.",
    group: "read",
    summary:
      "A task's changed files: committed on its branch against the base (`scope: branch`, PR base first), then uncommitted (`scope: working`). Returns { base, files[{ path, status, added, deleted, scope }] }; `base` is null when none resolves.",
    flags: [F.taskId()],
    handler: (ctx) =>
      readWorktree(ctx, "worktree-diff", [], (wt) =>
        (limited(ctx) ? limitedDiff : worktreeDiff)(wt.path, wt.prBaseRef),
      ),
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
        file: true,
        placeholder: "PATH",
        description:
          "Worktree-relative file path. With `--scope working` an absolute path reads that file wherever it is; `..` is refused.",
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
      readWorktree(
        ctx,
        "worktree-diff-file",
        ["path", "scope", "base", "turn", "ignore-whitespace"],
        (wt, resolved) => {
          const asked = ctx.args.require("scope")
          const path = ctx.args.require("path")
          const ignoreWhitespace = ctx.args.bool("ignore-whitespace") === true
          if (asked === "turn") {
            const turn = ctx.args.int("turn")
            const load = () =>
              worktreeTurnDiff(wt.path, wt.owner, path, { ignoreWhitespace, ...(turn !== undefined ? { turn } : {}) })
            return limited(ctx)
              ? limitedPreview(wt.path, path, (data) => data.turn.live, load, resolved.get(path))
              : load()
          }
          const scope = asked === "branch" || asked === "task" ? asked : "working"
          const load = () =>
            worktreeDiffFile(wt.path, path, scope, wt.prBaseRef, {
              ignoreWhitespace,
              ...(ctx.args.str("base") ? { base: ctx.args.str("base") as string } : {}),
            })
          return limited(ctx)
            ? limitedPreview(wt.path, path, () => scope !== "branch", load, resolved.get(path))
            : load()
        },
      ),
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
