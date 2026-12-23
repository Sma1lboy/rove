import { type FileHandle, open, realpath } from "node:fs/promises"
import { extname, join, sep } from "node:path"
import { isWorktreeRelative } from "@sma1lboy/rove-client/worktree/review-read.ts"
import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"

export const FILE_READ_MAX_BYTES = 5 * 1024 * 1024
export const FILE_PART_MAX_BYTES = 2 * 1024 * 1024

const MIME: Readonly<Record<string, string>> = {
  md: "text/markdown",
  markdown: "text/markdown",
  html: "text/html",
  htm: "text/html",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
}

const PART_MIME: Readonly<Record<string, string>> = {
  ...MIME,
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
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  json: "application/json",
  jsonl: "application/x-ndjson",
  ndjson: "application/x-ndjson",
  ipynb: "application/x-ipynb+json",
}

export interface PreviewFile {
  readonly path: string
  readonly mime: string
  readonly size: number
  readonly base64: string
}

export interface FilePart extends PreviewFile {
  readonly offset: number
  readonly version: string
}

async function realpathOrMissing(path: string, shown: string): Promise<string> {
  try {
    return await realpath(path)
  } catch {
    throw new ApiError(`${shown} does not exist`, "NOT_FOUND")
  }
}

async function openInside<T>(
  worktreePath: string,
  rel: string,
  types: Readonly<Record<string, string>>,
  refusal: string,
  read: (file: FileHandle, mime: string, size: number, mtimeMs: number) => Promise<T>,
): Promise<T> {
  if (rel === "" || rel.includes("\0") || !isWorktreeRelative(rel)) {
    throw new ApiError("path must be relative to the worktree", "BAD_ARGS")
  }
  const root = await realpathOrMissing(worktreePath, "the worktree")
  const real = await realpathOrMissing(join(worktreePath, rel), rel)
  if (!real.startsWith(root.endsWith(sep) ? root : root + sep)) {
    throw new ApiError("path is outside the worktree", "BAD_ARGS")
  }
  const mime = types[extname(real).slice(1).toLowerCase()]
  if (!mime) {
    throw new ApiError(refusal, "NOT_PREVIEWABLE", {
      hint: "read other files through the Files pane's diff or code view",
    })
  }
  const file = await open(real, "r")
  try {
    const stat = await file.stat()
    if (!stat.isFile()) throw new ApiError(`${rel} is not a regular file`, "NOT_PREVIEWABLE")
    return await read(file, mime, stat.size, stat.mtimeMs)
  } finally {
    await file.close()
  }
}

export function readPreviewFile(worktreePath: string, rel: string): Promise<PreviewFile> {
  const refusal = "only markdown, HTML, SVG, images, PDFs and the CSS, JS and fonts a page uses preview"
  return openInside(worktreePath, rel, MIME, refusal, async (file, mime, size) => {
    if (size > FILE_READ_MAX_BYTES) {
      throw new ApiError(`${rel} is ${size} bytes; a preview reads at most ${FILE_READ_MAX_BYTES}`, "TOO_LARGE", {
        size,
      })
    }
    const buffer = Buffer.allocUnsafe(size + 1)
    const { bytesRead } = await file.read(buffer, 0, size + 1, 0)
    if (bytesRead > size) throw new ApiError(`${rel} changed while it was read`, "TOO_LARGE")
    return { path: rel, mime, size: bytesRead, base64: buffer.subarray(0, bytesRead).toString("base64") }
  })
}

export function readFilePart(
  worktreePath: string,
  rel: string,
  offset = 0,
  length = FILE_PART_MAX_BYTES,
): Promise<FilePart> {
  const refusal = "only previewable files, video, audio, CSV, JSON and notebooks are read in parts"
  return openInside(worktreePath, rel, PART_MIME, refusal, async (file, mime, size, mtimeMs) => {
    const want = Math.max(0, Math.min(length, FILE_PART_MAX_BYTES, size - offset))
    const buffer = Buffer.allocUnsafe(want)
    let got = 0
    while (got < want) {
      const { bytesRead } = await file.read(buffer, got, want - got, offset + got)
      if (bytesRead === 0) break
      got += bytesRead
    }
    const base64 = buffer.subarray(0, got).toString("base64")
    return { path: rel, mime, size, offset, version: `${Math.round(mtimeMs)}-${size}`, base64 }
  })
}
