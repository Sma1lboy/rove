import { createHash } from "node:crypto"
import {
  constants,
  accessSync,
  chmodSync,
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
  writeFileSync,
} from "node:fs"
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path"
import { type Replaced, closeRoom, openRoom, placeNew, replaceFile } from "./daemon/infra/replace-file.ts"

export const TEXT_FILE_MAX_BYTES = 4 * 1024 * 1024

export interface DiskText {
  readonly text: string
  readonly rev: string
  readonly readOnly?: "binary" | "too-large" | "encoding"
}

export type TextWrite = { readonly rev: string } | { readonly conflict: DiskText | null; readonly kept?: string }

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

function follow(asked: string, shown: string): string {
  try {
    return realpathSync(asked)
  } catch (err) {
    if (!isMissing(err)) throw err
  }
  if (lstatSync(asked, { throwIfNoEntry: false })?.isSymbolicLink())
    throw new TextFileError("BAD_ARGS", `${shown} is a link to nothing`)
  try {
    return join(realpathSync(dirname(asked)), basename(asked))
  } catch (err) {
    if (isMissing(err)) throw new TextFileError("NOT_FOUND", `the folder of ${shown} does not exist`)
    throw err
  }
}

function anywhere(path: string): string {
  if (!isAbsolute(path) || path.includes("\0")) throw new TextFileError("BAD_ARGS", "path must be absolute")
  return follow(path, path)
}

function locate(root: string, rel: string): string {
  const parts = rel.split(/[\\/]/)
  if (rel === "" || rel.includes("\0") || isAbsolute(rel) || /^[a-z]:/i.test(rel) || parts.includes(".."))
    throw new TextFileError("BAD_ARGS", "path must be relative and stay inside its folder")
  if (namesGit(rel)) throw new TextFileError("BAD_ARGS", "files under .git are off limits")
  const base = realpathSync(root)
  const asked = join(base, rel)
  const real = follow(asked, rel)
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

function read(find: () => string, shown: string, maxBytes: number): DiskText | null {
  try {
    return readAt(find(), shown, maxBytes)?.disk ?? null
  } catch (err) {
    if (isMissing(err) || (err instanceof TextFileError && err.name === "NOT_FOUND")) return null
    throw err
  }
}

const WHY_NOT_TEXT = { binary: "not text", encoding: "not UTF-8 text", "too-large": "too large to edit" } as const

function revAt(path: string, maxBytes: number): string | null {
  try {
    return readAt(path, path, maxBytes)?.disk.rev ?? null
  } catch {
    return null
  }
}

function writable(path: string): boolean {
  try {
    accessSync(path, constants.W_OK)
    return true
  } catch {
    return false
  }
}

export interface WriteOptions {
  readonly force?: boolean
  readonly overNotText?: boolean
  readonly maxBytes?: number
}

function write(
  find: () => string,
  shown: string,
  text: string,
  baseRev: string | null,
  { force = false, overNotText = false, maxBytes = TEXT_FILE_MAX_BYTES }: WriteOptions = {},
): TextWrite {
  const bytes = Buffer.from(text, "utf8")
  if (bytes.length > maxBytes) throw new TextFileError("TOO_LARGE", `${shown} would be over ${maxBytes} bytes`)
  if (bytes.includes(0)) throw new TextFileError("BAD_ARGS", "text cannot hold a NUL byte")
  const rev = revOf(bytes)
  const path = find()
  const of = (at: string) => revAt(at, maxBytes)
  const room = openRoom(dirname(path), of)
  try {
    const next = join(room, "next")
    writeFileSync(next, bytes, { flag: "wx", mode: 0o600 })
    const now = readAt(path, shown, maxBytes)
    if (now?.disk.rev === rev) return { rev }
    if (!now ? baseRev !== null : now.disk.rev !== baseRev) return { conflict: now?.disk ?? null }
    const why = now?.disk.readOnly
    if (why && !overNotText) throw new TextFileError("FILE_NOT_TEXT", `${shown} is ${WHY_NOT_TEXT[why]}`)
    if (now && !force && !writable(path)) throw new TextFileError("FILE_READ_ONLY", `${shown} is read-only`)
    chmodSync(next, now ? now.mode : 0o666 & ~process.umask())
    const placed: Replaced = now
      ? replaceFile(room, next, path, { base: now.disk.rev, mine: rev, of })
      : { done: placeNew(next, path) }
    if (placed.done) return { rev }
    const disk = readAt(path, shown, maxBytes)?.disk ?? null
    return placed.kept ? { conflict: disk, kept: placed.kept } : { conflict: disk }
  } finally {
    closeRoom(room)
  }
}

export const readTextFile = (root: string, rel: string, maxBytes = TEXT_FILE_MAX_BYTES): DiskText | null =>
  read(() => locate(root, rel), rel, maxBytes)

export const writeTextFile = (
  root: string,
  rel: string,
  text: string,
  baseRev: string | null,
  options?: WriteOptions,
): TextWrite => write(() => locate(root, rel), rel, text, baseRev, options)

export const readTextAt = (path: string, maxBytes = TEXT_FILE_MAX_BYTES): DiskText | null =>
  read(() => anywhere(path), path, maxBytes)

export const writeTextAt = (path: string, text: string, baseRev: string | null, options?: WriteOptions): TextWrite =>
  write(() => anywhere(path), path, text, baseRev, options)
