import { realpathSync } from "node:fs"
import { relative } from "node:path"
import { execHostForWorktreePath } from "@sma1lboy/rove-core/exec/resolve.ts"
import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import { filePath } from "@sma1lboy/rove-core/worktree/folder.ts"
import { pathWithin } from "@sma1lboy/rove-daemon/path-identity.ts"
import { doneReading, keepReading, stageText, takeStaged, textBeingRead } from "@sma1lboy/rove-daemon/staged-text.ts"
import { inSteps } from "@sma1lboy/rove-daemon/steps.ts"
import type { TextEncoding } from "@sma1lboy/rove-daemon/text-encoding.ts"
import {
  type DiskText,
  EDIT_MAX_BYTES,
  type ReadHow,
  TEXT_FILE_MAX_BYTES,
  TextFileError,
  type TextWrite,
  readingAt,
  readingInside,
  writingAt,
  writingFile,
} from "@sma1lboy/rove-daemon/text-file.ts"

export const TEXT_PART_CHARS = 4 * 1024 * 1024

export interface FileText {
  readonly path: string
  readonly file: (DiskText & { readonly more?: true }) | "unchanged" | null
}

export interface TextAsked extends Omit<ReadHow, "recognize"> {
  readonly from?: number
}

async function at<T>(worktree: string, path: string, work: (full: string) => T | Promise<T>): Promise<T> {
  if (execHostForWorktreePath(worktree).isRemote)
    throw new ApiError("files of an ssh project cannot be edited here", "EDIT_UNSUPPORTED")
  const full = filePath(worktree, path)
  try {
    return await work(full)
  } catch (err) {
    if (err instanceof TextFileError) throw new ApiError(err.message, err.name)
    const code = (err as NodeJS.ErrnoException).code
    if (code === "EACCES" || code === "EPERM" || code === "EROFS")
      throw new ApiError(`Rove is not allowed to do this with ${full}`, "NOT_ALLOWED")
    throw err
  }
}

export const readFileText = (
  worktree: string,
  path: string,
  { from, known, encoding }: TextAsked = {},
  resolved?: string | null,
): Promise<FileText> =>
  at(worktree, path, async (full) => {
    if (resolved === null) return { path: full, file: null }
    const keyOf = (rev?: string) =>
      [resolved === undefined ? "any" : worktree, resolved ?? full, encoding ?? "", rev].join("\0")
    const next = from ? textBeingRead(keyOf(known)) : undefined
    const most = from === undefined ? TEXT_FILE_MAX_BYTES : EDIT_MAX_BYTES
    const how = { known: from ? undefined : known, encoding, recognize: from !== undefined }
    const steps = resolved === undefined ? readingAt(full, most, how) : readingInside(worktree, resolved, most, how)
    const file = next ?? (await inSteps(steps))
    if (!from && file && file.rev === known) return { path: full, file: "unchanged" }
    if (!file || from === undefined) return { path: full, file }
    const to = from + TEXT_PART_CHARS
    const text = file.text.slice(from, to)
    if (to >= file.text.length) {
      doneReading(keyOf(file.rev))
      return { path: full, file: { ...file, text } }
    }
    keepReading(keyOf(file.rev), file)
    return { path: full, file: { ...file, text, more: true } }
  })

function shortened(done: TextWrite): TextWrite {
  if (!("conflict" in done) || !done.conflict || done.conflict.text.length <= TEXT_PART_CHARS) return done
  return { ...done, conflict: { text: "", rev: done.conflict.rev, readOnly: "too-large" } }
}

export const writeFileText = (
  worktree: string,
  path: string,
  text: string,
  base: string | null,
  { insideOnly = false, encoding }: { insideOnly?: boolean; encoding?: TextEncoding } = {},
): Promise<TextWrite> =>
  at(worktree, path, async (full) => {
    const how = { maxBytes: EDIT_MAX_BYTES, encoding, strict: insideOnly }
    const inside = () => pathWithin(worktree, full) ?? relative(realpathSync(worktree), full)
    const steps = insideOnly ? writingFile(worktree, inside(), text, base, how) : writingAt(full, text, base, how)
    return shortened(await inSteps(steps))
  })

export const writeFilePart = (
  worktree: string,
  path: string,
  text: string,
  { staged, offset }: { staged?: string; offset: number },
): Promise<{ staged: string }> => at(worktree, path, () => stageText(staged, offset, text))

export const stagedText = (
  worktree: string,
  path: string,
  staged: string,
  offset: number,
  last: string,
): Promise<string> => at(worktree, path, () => takeStaged(staged, offset, last))
