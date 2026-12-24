import { isAbsolute, normalize } from "node:path"
import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import { runWorktreeGit } from "@sma1lboy/rove-core/worktree/content.ts"
import {
  type StatusEntry,
  listFiles,
  listIgnoredFiles,
  resolveBase,
  statusFiles,
  statusFilesBranch,
} from "@sma1lboy/rove-core/worktree/git-status.ts"
import { type PreviewData, loadFileAt, loadPreviewData } from "@sma1lboy/rove-core/worktree/preview-core.ts"

export type DiffScope = "branch" | "working"
export type PreviewScope = DiffScope | "task"

export interface DiffFileChange {
  readonly status: string
  readonly added: number | null
  readonly deleted: number | null
}

export interface DiffFileRow extends DiffFileChange {
  readonly path: string
  readonly scope: DiffScope
  readonly committed?: DiffFileChange
}

export interface WorktreeDiff {
  readonly base: string | null
  readonly files: readonly DiffFileRow[]
}

function flatten(entries: readonly StatusEntry[], scope: DiffScope): DiffFileRow[] {
  return entries.flatMap((e): DiffFileRow[] =>
    e.children?.length
      ? flatten(e.children, scope)
      : [{ path: e.path, status: e.status, added: e.added ?? null, deleted: e.deleted ?? null, scope }],
  )
}

export function worktreeFiles(worktreePath: string, ignored = false): Promise<string[]> {
  return ignored ? listIgnoredFiles(worktreePath) : listFiles(worktreePath)
}

export async function worktreeDiff(worktreePath: string, prBaseRef?: string): Promise<WorktreeDiff> {
  const base = await resolveBase(worktreePath, prBaseRef)
  const [branch, working] = await Promise.all([
    base ? statusFilesBranch(worktreePath, base) : Promise.resolve([]),
    statusFiles(worktreePath),
  ])
  const rows = new Map(flatten(branch, "branch").map((row) => [row.path, row]))
  for (const row of flatten(working, "working")) {
    const was = rows.get(row.path)
    rows.set(
      row.path,
      was ? { ...row, committed: { status: was.status, added: was.added, deleted: was.deleted } } : row,
    )
  }
  return { base, files: [...rows.values()] }
}

export function diffRowsIn(files: readonly DiffFileRow[], scope: DiffScope): DiffFileRow[] {
  if (scope === "working") return files.filter((row) => row.scope === "working")
  return files.flatMap((row): DiffFileRow[] =>
    row.scope === "branch" ? [row] : row.committed ? [{ path: row.path, scope: "branch", ...row.committed }] : [],
  )
}

export function isWorktreeRelative(path: string): boolean {
  return !isAbsolute(path) && !normalize(path).split(/[\\/]/).includes("..")
}

export interface DiffRefs {
  readonly branches: readonly string[]
  readonly remotes: readonly string[]
  readonly tags: readonly string[]
  readonly commits: readonly { readonly sha: string; readonly subject: string; readonly at?: number }[]
}

const REF_LIST_LIMIT = 200
const COMMIT_LIST_LIMIT = 30

async function listRefs(worktreePath: string, pattern: string): Promise<string[]> {
  const res = await runWorktreeGit(worktreePath, [
    "for-each-ref",
    "--format=%(refname:short)",
    `--count=${REF_LIST_LIMIT}`,
    pattern,
  ])
  return res.status === 0 ? res.stdout.split("\n").filter((l) => l.length > 0 && !l.endsWith("/HEAD")) : []
}

export async function worktreeRefs(worktreePath: string): Promise<DiffRefs> {
  const [branches, remotes, tags, log] = await Promise.all([
    listRefs(worktreePath, "refs/heads"),
    listRefs(worktreePath, "refs/remotes"),
    listRefs(worktreePath, "refs/tags"),
    runWorktreeGit(worktreePath, ["log", `--max-count=${COMMIT_LIST_LIMIT}`, "--format=%h%x09%ct%x09%s"]),
  ])
  const commits =
    log.status === 0
      ? log.stdout
          .split("\n")
          .filter((l) => l.includes("\t"))
          .map((l) => {
            const [sha = "", time = "", ...subject] = l.split("\t")
            return { sha, subject: subject.join("\t"), at: Number(time) * 1000 }
          })
      : []
  return { branches, remotes, tags, commits }
}

export async function checkRef(worktreePath: string, ref: string): Promise<string | null> {
  const typed = ref.trim()
  if (typed.length === 0 || typed.startsWith("-") || /[\s\0]/.test(typed)) return null
  const res = await runWorktreeGit(worktreePath, ["rev-parse", "--verify", "--quiet", `${typed}^{commit}`])
  return res.status === 0 ? typed : null
}

export async function worktreeDiffFile(
  worktreePath: string,
  path: string,
  scope: PreviewScope,
  prBaseRef?: string,
  opts: { ignoreWhitespace?: boolean; base?: string } = {},
): Promise<PreviewData> {
  if (isAbsolute(path) && scope === "working") return loadFileAt(worktreePath, path)
  if (!isWorktreeRelative(path)) throw new ApiError("path must be relative to the worktree", "BAD_ARGS")
  const { base: asked, ...preview } = opts
  if (asked !== undefined && scope !== "task") throw new ApiError("--base only applies to --scope task", "BAD_ARGS")
  if (scope === "working") return loadPreviewData(worktreePath, path, undefined, preview)
  let base: string | null
  if (asked !== undefined) {
    base = await checkRef(worktreePath, asked)
    if (!base) throw new ApiError(`${asked} is not a commit in this repository`, "BAD_REF")
  } else base = await resolveBase(worktreePath, prBaseRef)
  if (!base) throw new ApiError("could not resolve a base branch for this task", "NO_BASE")
  return loadPreviewData(worktreePath, path, scope === "task" ? { base, working: true } : { base }, preview)
}
