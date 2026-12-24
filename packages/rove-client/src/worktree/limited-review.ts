import { resolve } from "node:path"
import { execHostForWorktreePath } from "@sma1lboy/rove-core/exec/resolve.ts"
import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import type { SearchEnd, SearchFile } from "@sma1lboy/rove-core/lib/pure/files/text-search-result.ts"
import { ENTER_FOLDER, realOn } from "@sma1lboy/rove-core/worktree/file-on.ts"
import { listFolder } from "@sma1lboy/rove-core/worktree/folder.ts"
import { filesInside, hitsInside, previewInside } from "@sma1lboy/rove-core/worktree/limited/confirm.ts"
import type { PreviewData } from "@sma1lboy/rove-core/worktree/preview-core.ts"
import { enterFolder } from "@sma1lboy/rove-daemon/daemon/infra/held-folder.ts"
import { type WorktreeDiff, worktreeDiff, worktreeFiles } from "./review-read.ts"

async function rootOf(worktree: string) {
  const exec = execHostForWorktreePath(worktree)
  const root = await realOn(exec, worktree)
  if (root === null) throw new ApiError("the worktree does not exist", "NOT_FOUND")
  return { exec, root }
}

export async function limitedFiles(worktree: string, ignored = false): Promise<string[]> {
  const { exec, root } = await rootOf(worktree)
  return filesInside(exec, root, root, await worktreeFiles(worktree, ignored))
}

export async function limitedFolder(worktree: string, typed: string, dir: string): ReturnType<typeof listFolder> {
  const { exec, root } = await rootOf(worktree)
  if (exec.isRemote) {
    const { exitCode, stdout } = await exec.run([
      "sh",
      "-c",
      `root=$1; dir=$2; ${ENTER_FOLDER}; ls -1Ap`,
      "sh",
      root,
      dir,
    ])
    if (exitCode !== 0 && !stdout) throw new ApiError(`${typed} is not a folder`, "NOT_FOUND")
    return { dir, files: stdout.split("\n").filter(Boolean) }
  }
  const held = enterFolder(root, dir, typed)
  try {
    return { dir, files: (await listFolder(worktree, held.at, false)).files }
  } finally {
    held.close()
  }
}

export async function limitedHits(
  worktree: string,
  dir: string | undefined,
  { found, end }: { readonly found: readonly SearchFile[]; readonly end: SearchEnd },
): Promise<{ readonly found: readonly SearchFile[]; readonly end: SearchEnd }> {
  const { exec, root } = await rootOf(worktree)
  const kept = await hitsInside(exec, root, dir ?? root, found)
  const count = (files: readonly SearchFile[]) => files.reduce((sum, { hits, more = 0 }) => sum + hits.length + more, 0)
  const dropped = { files: found.length - kept.length, matches: count(found) - count(kept) }
  return { found: kept, end: { ...end, files: end.files - dropped.files, matches: end.matches - dropped.matches } }
}

export async function limitedDiff(worktree: string, prBaseRef?: string): Promise<WorktreeDiff> {
  const { exec, root } = await rootOf(worktree)
  const { base, files } = await worktreeDiff(worktree, prBaseRef)
  const added = files.filter((row) => row.status === "?").map((row) => row.path)
  const real = new Set(await filesInside(exec, root, root, added))
  return { base, files: files.filter((row) => row.status !== "?" || real.has(row.path)) }
}

export const limitedPreview = <T extends PreviewData>(
  worktree: string,
  path: string,
  fromDisk: (data: T) => boolean,
  load: () => Promise<T>,
  real?: string | null,
): Promise<T> =>
  previewInside(
    { exec: execHostForWorktreePath(worktree), path: worktree },
    real ?? resolve(worktree, path),
    fromDisk,
    load,
  )
