import { type FileHandle, open, stat } from "node:fs/promises"
import { extname } from "node:path"
import { PREVIEW_MIME, type PreviewFile } from "@sma1lboy/rove-client/worktree/file-read.ts"
import { execHostForWorktreePath } from "@sma1lboy/rove-core/exec/resolve.ts"
import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import { localVersion, readPartOver } from "@sma1lboy/rove-core/worktree/file-on.ts"
import { filePath } from "@sma1lboy/rove-core/worktree/folder.ts"
import { readInside } from "@sma1lboy/rove-core/worktree/limited/read-inside.ts"

export const FILE_PART_MAX_BYTES = 2 * 1024 * 1024

export const MEDIA_MIME: Readonly<Record<string, string>> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
}

const PART_MIME: Readonly<Record<string, string>> = {
  ...PREVIEW_MIME,
  ...MEDIA_MIME,
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  json: "application/json",
  jsonl: "application/x-ndjson",
  ndjson: "application/x-ndjson",
  ipynb: "application/x-ipynb+json",
}

export interface FilePart extends PreviewFile {
  readonly offset: number
}

async function openRegular(real: string, path: string): Promise<FileHandle> {
  const found = await stat(real).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "EACCES" || err.code === "EPERM") throw new ApiError(`${path} cannot be read`, "NOT_READABLE")
    throw new ApiError(`${path} does not exist`, "NOT_FOUND")
  })
  if (!found.isFile()) throw new ApiError(`${path} is not a regular file`, "NOT_PREVIEWABLE")
  return open(real, "r").catch(() => {
    throw new ApiError(`${path} cannot be read`, "NOT_READABLE")
  })
}

export async function openFileHere(worktreePath: string, path: string): Promise<FileHandle | null> {
  if (process.platform === "win32" || execHostForWorktreePath(worktreePath).isRemote) return null
  return openRegular(filePath(worktreePath, path), path)
}

export async function readFilePart(
  worktreePath: string,
  path: string,
  offset = 0,
  length = FILE_PART_MAX_BYTES,
  resolved?: string | null,
): Promise<FilePart> {
  if (path === "" || path.includes("\0")) throw new ApiError("path is empty or not a path", "BAD_ARGS")
  if (resolved === null) throw new ApiError(`${path} does not exist`, "NOT_FOUND")
  const real = resolved ?? filePath(worktreePath, path)
  const mime = PART_MIME[extname(path).slice(1).toLowerCase()] ?? "application/octet-stream"
  const exec = execHostForWorktreePath(worktreePath)
  if (exec.isRemote || resolved !== undefined) {
    const range = { offset, length: Math.max(0, Math.min(length, FILE_PART_MAX_BYTES)) }
    const read =
      resolved === undefined ? readPartOver(exec, real, path, range) : readInside(exec, worktreePath, real, path, range)
    const { size, version, bytes } = await read
    return { path, mime, size, offset, version, base64: bytes.toString("base64") }
  }
  const file = await openRegular(real, path)
  try {
    const stat = await file.stat()
    const { size } = stat
    const want = Math.max(0, Math.min(length, FILE_PART_MAX_BYTES, size - offset))
    const buffer = Buffer.allocUnsafe(want)
    let got = 0
    while (got < want) {
      const { bytesRead } = await file.read(buffer, got, want - got, offset + got)
      if (bytesRead === 0) break
      got += bytesRead
    }
    return {
      path,
      mime,
      size,
      offset,
      version: localVersion(stat),
      base64: buffer.subarray(0, got).toString("base64"),
    }
  } finally {
    await file.close()
  }
}
