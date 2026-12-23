import { realpathSync } from "node:fs"
import { relative } from "node:path"
import { execHostForWorktreePath } from "@sma1lboy/rove-core/exec/resolve.ts"
import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import { filePath } from "@sma1lboy/rove-core/worktree/folder.ts"
import { pathWithin } from "@sma1lboy/rove-daemon/path-identity.ts"
import {
  type DiskText,
  TextFileError,
  type TextWrite,
  readTextAt,
  readTextInside,
  writeTextAt,
  writeTextFile,
} from "@sma1lboy/rove-daemon/text-file.ts"

export interface FileText {
  readonly path: string
  readonly file: DiskText | "unchanged" | null
}

function at<T>(worktree: string, path: string, work: (full: string) => T): T {
  if (execHostForWorktreePath(worktree).isRemote)
    throw new ApiError("files of an ssh project cannot be edited here", "EDIT_UNSUPPORTED")
  const full = filePath(worktree, path)
  try {
    return work(full)
  } catch (err) {
    if (err instanceof TextFileError) throw new ApiError(err.message, err.name)
    const code = (err as NodeJS.ErrnoException).code
    if (code === "EACCES" || code === "EPERM" || code === "EROFS")
      throw new ApiError(`Rove is not allowed to do this with ${full}`, "NOT_ALLOWED")
    throw err
  }
}

export const readFileText = (worktree: string, path: string, known?: string, resolved?: string | null): FileText =>
  at(worktree, path, (full) => {
    const file =
      resolved === null ? null : resolved === undefined ? readTextAt(full) : readTextInside(worktree, resolved)
    return { path: full, file: file && file.rev === known ? "unchanged" : file }
  })

export const writeFileText = (
  worktree: string,
  path: string,
  text: string,
  base: string | null,
  { insideOnly = false, force = false } = {},
): TextWrite =>
  at(worktree, path, (full) =>
    insideOnly
      ? writeTextFile(worktree, pathWithin(worktree, full) ?? relative(realpathSync(worktree), full), text, base, {
          force,
          strict: true,
        })
      : writeTextAt(full, text, base, { force }),
  )
