import { open } from "node:fs/promises"
import { extname, sep } from "node:path"
import { execHostForWorktreePath } from "@sma1lboy/rove-core/exec/resolve.ts"
import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import { localVersion, readPartOver, realOn } from "@sma1lboy/rove-core/worktree/file-on.ts"
import { filePath } from "@sma1lboy/rove-core/worktree/folder.ts"
import { readInside } from "@sma1lboy/rove-core/worktree/limited/read-inside.ts"

export const FILE_READ_MAX_BYTES = 5 * 1024 * 1024
const WHOLE = { wholeUpTo: FILE_READ_MAX_BYTES }

export const PREVIEW_MIME: Readonly<Record<string, string>> = {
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
  mmd: "text/vnd.mermaid",
  mermaid: "text/vnd.mermaid",
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
}

export interface PreviewFile {
  readonly path: string
  readonly mime: string
  readonly size: number
  readonly version: string
  readonly base64: string
  readonly outside?: true
}

function tooLarge(rel: string, size: number): ApiError {
  return new ApiError(`${rel} is ${size} bytes; a preview reads at most ${FILE_READ_MAX_BYTES}`, "TOO_LARGE", { size })
}

export async function readPreviewFile(
  worktreePath: string,
  rel: string,
  resolved?: string | null,
): Promise<PreviewFile> {
  if (rel === "" || rel.includes("\0")) throw new ApiError("path is empty or not a path", "BAD_ARGS")
  const exec = execHostForWorktreePath(worktreePath)
  const path = filePath(worktreePath, rel)
  const real =
    resolved !== undefined
      ? resolved
      : await realOn(exec, path).catch(() => {
          throw new ApiError(`${rel} cannot be read`, "NOT_READABLE")
        })
  if (real === null) throw new ApiError(`${rel} does not exist`, "NOT_FOUND")
  const root = (await realOn(exec, worktreePath).catch(() => null)) ?? worktreePath
  const outside = real.startsWith(root.endsWith(sep) ? root : root + sep) ? {} : ({ outside: true } as const)
  const mime = PREVIEW_MIME[extname(real).slice(1).toLowerCase()]
  if (!mime) {
    throw new ApiError(
      "only markdown, Mermaid, HTML, SVG, images, PDFs and the CSS, JS and fonts a page uses preview",
      "NOT_PREVIEWABLE",
      {
        hint: "read other files through the Files pane's diff or code view",
      },
    )
  }
  if (exec.isRemote || resolved !== undefined) {
    const read =
      resolved === undefined ? readPartOver(exec, real, rel, WHOLE) : readInside(exec, root, real, rel, WHOLE)
    const { size, version, bytes } = await read
    if (size > FILE_READ_MAX_BYTES) throw tooLarge(rel, size)
    return { path: rel, mime, size, version, base64: bytes.toString("base64"), ...outside }
  }
  const file = await open(real, "r")
  try {
    const stat = await file.stat()
    const { size } = stat
    if (!stat.isFile()) throw new ApiError(`${rel} is not a regular file`, "NOT_PREVIEWABLE")
    if (size > FILE_READ_MAX_BYTES) throw tooLarge(rel, size)
    const buffer = Buffer.allocUnsafe(size + 1)
    const { bytesRead } = await file.read(buffer, 0, size + 1, 0)
    if (bytesRead > size) throw new ApiError(`${rel} changed while it was read`, "TOO_LARGE")
    const base64 = buffer.subarray(0, bytesRead).toString("base64")
    return { path: rel, mime, size: bytesRead, version: localVersion(stat), base64, ...outside }
  } finally {
    await file.close()
  }
}
