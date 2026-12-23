import { createHash } from "node:crypto"
import {
  constants,
  accessSync,
  closeSync,
  fchmodSync,
  fstatSync,
  openSync,
  readSync,
  realpathSync,
  writeFileSync,
} from "node:fs"
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path"
import { change } from "./daemon/infra/held-change.ts"
import { type Entry, UnpinnedDiskError, enter, namesGit } from "./daemon/infra/held-folder.ts"
import { isMissing, realFile } from "./daemon/infra/real-file.ts"
import { NEXT, type Replaced, closeRoom, openRoom, placeNew, replaceFile } from "./daemon/infra/replace-file.ts"

export const TEXT_FILE_MAX_BYTES = 4 * 1024 * 1024

export interface DiskText {
  readonly text: string
  readonly rev: string
  readonly readOnly?: "binary" | "too-large" | "encoding"
}

export type TextWrite =
  | { readonly rev: string; readonly locked?: true }
  | { readonly conflict: DiskText | null; readonly kept?: string }

export class TextFileError extends Error {
  constructor(code: string, message: string) {
    super(message)
    this.name = code
  }
}

const revOf = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex")

function follow(asked: string, shown: string): string {
  try {
    const { path, found } = realFile(asked)
    if (found === "dead-link") throw new TextFileError("BAD_ARGS", `${shown} is a link to nothing`)
    return path
  } catch (err) {
    if (isMissing(err)) throw new TextFileError("NOT_FOUND", `the folder of ${shown} does not exist`)
    throw err
  }
}

interface Place extends Entry {
  readonly pinned: boolean
}

function anywhere(path: string): Place {
  if (!isAbsolute(path) || path.includes("\0")) throw new TextFileError("BAD_ARGS", "path must be absolute")
  const real = follow(path, path)
  return { at: real, real, pinned: false, close: () => {} }
}

function locate(root: string, rel: string, strict = false): Place {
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
  try {
    return { ...enter(base, real, rel), pinned: true }
  } catch (err) {
    if (strict || !(err instanceof UnpinnedDiskError)) throw err
    return { at: real, real, pinned: false, close: () => {} }
  }
}

function readAt(path: string, rel: string, maxBytes: number): { disk: DiskText; mode: number; uid: number } | null {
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
    const { uid } = stat
    const tooLarge = { text: "", rev: `large-${stat.size}-${stat.mtimeMs}`, readOnly: "too-large" as const }
    if (stat.size > maxBytes) return { disk: tooLarge, mode, uid }
    const buffer = Buffer.allocUnsafe(maxBytes + 1)
    let length = 0
    while (length <= maxBytes) {
      const got = readSync(fd, buffer, length, buffer.length - length, null)
      if (got === 0) break
      length += got
    }
    if (length > maxBytes) return { disk: tooLarge, mode, uid }
    const bytes = buffer.subarray(0, length)
    const rev = revOf(bytes)
    if (bytes.includes(0)) return { disk: { text: "", rev, readOnly: "binary" }, mode, uid }
    try {
      return {
        disk: { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes), rev },
        mode,
        uid,
      }
    } catch {
      return { disk: { text: "", rev, readOnly: "encoding" }, mode, uid }
    }
  } finally {
    closeSync(fd)
  }
}

function read(find: () => Place, shown: string, maxBytes: number): DiskText | null {
  let place: Place | undefined
  try {
    place = find()
    return readAt(place.at, shown, maxBytes)?.disk ?? null
  } catch (err) {
    if (isMissing(err) || (err instanceof TextFileError && err.name === "NOT_FOUND")) return null
    throw err
  } finally {
    place?.close()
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
  } catch (err) {
    return isMissing(err)
  }
}

export interface WriteOptions {
  readonly overNotText?: boolean
  readonly maxBytes?: number
  readonly strict?: boolean
}

function write(
  find: () => Place,
  shown: string,
  text: string,
  baseRev: string | null,
  { overNotText = false, maxBytes = TEXT_FILE_MAX_BYTES }: WriteOptions = {},
): TextWrite {
  const bytes = Buffer.from(text, "utf8")
  if (bytes.length > maxBytes) throw new TextFileError("TOO_LARGE", `${shown} would be over ${maxBytes} bytes`)
  if (bytes.includes(0)) throw new TextFileError("BAD_ARGS", "text cannot hold a NUL byte")
  const place = find()
  try {
    return writeAt(place, shown, bytes, baseRev, { overNotText, maxBytes })
  } finally {
    place.close()
  }
}

function writeAt(
  { at: path, real, pinned }: Place,
  shown: string,
  bytes: Buffer,
  baseRev: string | null,
  { overNotText, maxBytes }: Required<Omit<WriteOptions, "strict">>,
): TextWrite {
  const rev = revOf(bytes)
  const of = (at: string) => revAt(at, maxBytes)
  const room = openRoom(dirname(path), of, pinned)
  let fd: number | undefined
  try {
    const next = join(room.at, NEXT)
    fd = change(next, (at) => openSync(at, "wx", 0o600))
    writeFileSync(fd, bytes)
    const now = readAt(path, shown, maxBytes)
    if (now?.disk.rev === rev) return { rev }
    if (!now ? baseRev !== null : now.disk.rev !== baseRev) return { conflict: now?.disk ?? null }
    const why = now?.disk.readOnly
    if (why && !overNotText) throw new TextFileError("FILE_NOT_TEXT", `${shown} is ${WHY_NOT_TEXT[why]}`)
    const locked = now !== null && !writable(path)
    if (locked && process.getuid && now.uid !== process.getuid())
      throw new TextFileError("NOT_ALLOWED", `Rove is not allowed to write ${shown}`)
    fchmodSync(fd, now ? now.mode : 0o666 & ~process.umask())
    const placed: Replaced = now
      ? replaceFile(room, path, { base: now.disk.rev, mine: rev, of })
      : { done: placeNew(next, path) }
    if (placed.done) return locked ? { rev, locked } : { rev }
    const disk = readAt(path, shown, maxBytes)?.disk ?? null
    return placed.kept ? { conflict: disk, kept: join(dirname(real), basename(placed.kept)) } : { conflict: disk }
  } finally {
    if (fd !== undefined) closeSync(fd)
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
): TextWrite => write(() => locate(root, rel, options?.strict), rel, text, baseRev, options)

export const readTextInside = (root: string, real: string): DiskText | null =>
  read(() => ({ ...enter(root, real), pinned: true }), real, TEXT_FILE_MAX_BYTES)

export const readTextAt = (path: string, maxBytes = TEXT_FILE_MAX_BYTES): DiskText | null =>
  read(() => anywhere(path), path, maxBytes)

export const writeTextAt = (path: string, text: string, baseRev: string | null, options?: WriteOptions): TextWrite =>
  write(() => anywhere(path), path, text, baseRev, options)
