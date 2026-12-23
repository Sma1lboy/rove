import { createHash, randomUUID } from "node:crypto"
import {
  chmodSync,
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path"

export const TEXT_FILE_MAX_BYTES = 1024 * 1024

export interface DiskText {
  readonly text: string
  readonly rev: string
  readonly readOnly?: "binary" | "too-large" | "encoding"
}

export type TextWrite = { readonly rev: string } | { readonly conflict: DiskText | null }

export class TextFileError extends Error {
  constructor(code: string, message: string) {
    super(message)
    this.name = code
  }
}

const isMissing = (err: unknown): boolean => {
  const code = (err as NodeJS.ErrnoException).code
  return code === "ENOENT" || code === "ENOTDIR"
}
const revOf = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex")
const namesGit = (path: string): boolean => path.split(/[\\/]/).some((part) => /^\.git[. ]*$/i.test(part))

function locate(root: string, rel: string): string {
  const parts = rel.split(/[\\/]/)
  if (rel === "" || rel.includes("\0") || isAbsolute(rel) || /^[a-z]:/i.test(rel) || parts.includes(".."))
    throw new TextFileError("BAD_ARGS", "path must be relative and stay inside its folder")
  if (namesGit(rel)) throw new TextFileError("BAD_ARGS", "files under .git are off limits")
  const base = realpathSync(root)
  const asked = join(base, rel)
  let real: string
  try {
    real = realpathSync(asked)
  } catch (err) {
    if (!isMissing(err)) throw err
    if (lstatSync(asked, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new TextFileError("BAD_ARGS", `${rel} is a link to nothing`)
    try {
      real = join(realpathSync(dirname(asked)), basename(asked))
    } catch (parent) {
      if (isMissing(parent)) throw new TextFileError("NOT_FOUND", `the folder of ${rel} does not exist`)
      throw parent
    }
  }
  const inside = relative(base, real)
  if (inside === "" || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside) || namesGit(inside))
    throw new TextFileError("BAD_ARGS", `${rel} leads outside its folder`)
  return real
}

function readAt(path: string, rel: string, maxBytes: number): { disk: DiskText; mode: number } | null {
  let fd: number
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  } catch (err) {
    if (isMissing(err)) return null
    throw err
  }
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile()) throw new TextFileError("BAD_ARGS", `${rel} is not a file`)
    const mode = stat.mode & 0o777
    const tooLarge = { text: "", rev: `large-${stat.size}-${stat.mtimeMs}`, readOnly: "too-large" as const }
    if (stat.size > maxBytes) return { disk: tooLarge, mode }
    const buffer = Buffer.allocUnsafe(maxBytes + 1)
    let length = 0
    while (length <= maxBytes) {
      const got = readSync(fd, buffer, length, buffer.length - length, null)
      if (got === 0) break
      length += got
    }
    if (length > maxBytes) return { disk: tooLarge, mode }
    const bytes = buffer.subarray(0, length)
    const rev = revOf(bytes)
    if (bytes.includes(0)) return { disk: { text: "", rev, readOnly: "binary" }, mode }
    try {
      return { disk: { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes), rev }, mode }
    } catch {
      return { disk: { text: "", rev, readOnly: "encoding" }, mode }
    }
  } finally {
    closeSync(fd)
  }
}

export function readTextFile(root: string, rel: string, maxBytes = TEXT_FILE_MAX_BYTES): DiskText | null {
  try {
    return readAt(locate(root, rel), rel, maxBytes)?.disk ?? null
  } catch (err) {
    if (isMissing(err) || (err instanceof TextFileError && err.name === "NOT_FOUND")) return null
    throw err
  }
}

export function writeTextFile(
  root: string,
  rel: string,
  text: string,
  baseRev: string | null,
  maxBytes = TEXT_FILE_MAX_BYTES,
): TextWrite {
  const bytes = Buffer.from(text, "utf8")
  if (bytes.length > maxBytes) throw new TextFileError("TOO_LARGE", `${rel} would be over ${maxBytes} bytes`)
  if (bytes.includes(0)) throw new TextFileError("BAD_ARGS", "text cannot hold a NUL byte")
  const rev = revOf(bytes)
  const path = locate(root, rel)
  const tmp = join(dirname(path), `.rove-${randomUUID()}.tmp`)
  try {
    writeFileSync(tmp, bytes, { flag: "wx" })
    const now = readAt(path, rel, maxBytes)
    if (now?.disk.rev === rev) return { rev }
    if ((now?.disk.rev ?? null) !== baseRev) return { conflict: now?.disk ?? null }
    if (now) chmodSync(tmp, now.mode)
    renameSync(tmp, path)
    return { rev }
  } finally {
    rmSync(tmp, { force: true })
  }
}
