import { createHash } from "node:crypto"
import {
  constants,
  type BigIntStats,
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
import { type Steps, atOnce } from "./steps.ts"
import { type TextEncoding, decoding, encodeText } from "./text-encoding.ts"

export const TEXT_FILE_MAX_BYTES = 4 * 1024 * 1024
export const EDIT_MAX_BYTES = 50 * 1024 * 1024

export interface DiskText {
  readonly text: string
  readonly rev: string
  readonly encoding?: TextEncoding
  readonly readOnly?: "binary" | "too-large" | "encoding"
}

export interface ReadHow {
  readonly encoding?: TextEncoding
  readonly recognize?: boolean
  readonly known?: string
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

const STAMPED_FROM_BYTES = 1024 * 1024
const STILL_FOR_MS = 2000
const STAMPS_KEPT = 50
const stamps = new Map<string, string>()

const stampOf = (stat: BigIntStats): string => [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(" ")

function keepStamp(stamp: string, stat: BigIntStats, rev: string): void {
  if (stat.size < STAMPED_FROM_BYTES || Date.now() - Number(stat.ctimeMs) < STILL_FOR_MS) return
  stamps.delete(stamp)
  stamps.set(stamp, rev)
  for (const oldest of stamps.keys()) if (stamps.size > STAMPS_KEPT) stamps.delete(oldest)
}

const READABLE_KEPT = 50
const readable = new Set<string>()

function keepReadable(encoding: TextEncoding, rev: string): void {
  readable.add(`${encoding} ${rev}`)
  for (const oldest of readable) if (readable.size > READABLE_KEPT) readable.delete(oldest)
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

function bytesIn(fd: number, size: number, maxBytes: number): Buffer | null {
  let buffer = Buffer.allocUnsafe(Math.min(size, maxBytes) + 1)
  let length = 0
  for (;;) {
    const got = readSync(fd, buffer, length, buffer.length - length, null)
    if (got === 0) return buffer.subarray(0, length)
    length += got
    if (length > maxBytes) return null
    if (length === buffer.length) buffer = Buffer.concat([buffer], Math.min(length * 2, maxBytes + 1))
  }
}

interface Seen {
  readonly stamp: string
  readonly rev: string
}

interface Taken {
  readonly stamp?: string
  readonly mode: number
  readonly uid: number
  readonly disk?: DiskText
  readonly bytes: Buffer
  readonly rev?: string
  readonly keep?: (rev: string) => void
}

const NOTHING = Buffer.alloc(0)

function takeAt(
  path: string,
  rel: string,
  maxBytes: number,
  { recognize, known }: ReadHow = {},
  seen?: Seen,
): Taken | null {
  let fd: number
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  } catch (err) {
    if (isMissing(err)) return null
    throw err
  }
  try {
    const stat = fstatSync(fd, { bigint: true })
    if (!stat.isFile()) throw new TextFileError("BAD_ARGS", `${rel} is not a file`)
    const mode = Number(stat.mode) & 0o777
    const uid = Number(stat.uid)
    const tooLarge = { text: "", rev: `large-${stat.size}-${stat.mtimeNs}`, readOnly: "too-large" as const }
    if (stat.size > maxBytes) return { disk: tooLarge, bytes: NOTHING, mode, uid }
    const stamp = stampOf(stat)
    if (known !== undefined && stamps.get(stamp) === known)
      return { disk: { text: "", rev: known }, bytes: NOTHING, mode, uid }
    if (seen?.stamp === stamp) return { bytes: NOTHING, rev: seen.rev, mode, uid }
    const bytes = bytesIn(fd, Number(stat.size), maxBytes)
    if (!bytes) return { disk: tooLarge, bytes: NOTHING, mode, uid }
    const still = stampOf(fstatSync(fd, { bigint: true })) === stamp
    const rev = recognize ? stamps.get(stamp) : undefined
    return still
      ? { bytes, mode, uid, rev, stamp, keep: (rev) => keepStamp(stamp, stat, rev) }
      : { bytes, mode, uid, rev }
  } finally {
    closeSync(fd)
  }
}

function* judging({ disk, bytes, keep, ...taken }: Taken, { encoding, recognize }: ReadHow): Steps<DiskText> {
  if (disk) return disk
  yield
  const rev = taken.rev ?? revOf(bytes)
  keep?.(rev)
  yield
  const sure = recognize ? yield* decoding(bytes) : undefined
  yield
  const read = sure && ("text" in sure || !encoding) ? sure : yield* decoding(bytes, encoding ?? "utf-8")
  if ("readOnly" in read) return { text: "", rev, readOnly: read.readOnly }
  keepReadable(read.encoding, rev)
  return read.encoding === "utf-8" ? { text: read.text, rev } : { text: read.text, rev, encoding: read.encoding }
}

function* reading(find: () => Place, shown: string, maxBytes: number, how: ReadHow = {}): Steps<DiskText | null> {
  const taken = take(find, shown, maxBytes, how)
  return taken && (yield* judging(taken, how))
}

function take(find: () => Place, shown: string, maxBytes: number, how: ReadHow): Taken | null {
  let place: Place | undefined
  try {
    place = find()
    return takeAt(place.at, shown, maxBytes, how)
  } catch (err) {
    if (isMissing(err) || (err instanceof TextFileError && err.name === "NOT_FOUND")) return null
    throw err
  } finally {
    place?.close()
  }
}

const WHY_NOT_TEXT = {
  binary: "not text",
  encoding: "not text in the encoding it is saved in",
  "too-large": "too large to edit",
} as const

const revIn = (taken: Taken | null): string | null => taken && (taken.disk?.rev ?? taken.rev ?? revOf(taken.bytes))

function revAt(path: string, maxBytes: number): string | null {
  try {
    return revIn(takeAt(path, path, maxBytes))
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
  readonly encoding?: TextEncoding
}

function* lookFirst(find: () => Place, shown: string, maxBytes: number): Steps<Seen | undefined> {
  const taken = take(find, shown, maxBytes, {})
  yield
  if (!taken?.stamp) return undefined
  const rev = revOf(taken.bytes)
  yield
  return { stamp: taken.stamp, rev }
}

function* writing(
  find: () => Place,
  shown: string,
  text: string,
  baseRev: string | null,
  { overNotText = false, maxBytes = TEXT_FILE_MAX_BYTES, encoding = "utf-8" }: WriteOptions = {},
): Steps<TextWrite> {
  if (text.includes("\0")) throw new TextFileError("BAD_ARGS", "text cannot hold a NUL character")
  yield
  const encoded = encodeText(text, encoding)
  if ("missing" in encoded)
    throw new TextFileError("NOT_IN_ENCODING", `${encoding} has no ${encoded.missing.join(" ")}`)
  const { bytes } = encoded
  if (bytes.length > maxBytes) throw new TextFileError("TOO_LARGE", `${shown} would be over ${maxBytes} bytes`)
  yield
  const rev = revOf(bytes)
  yield
  const seen = bytes.length < STAMPED_FROM_BYTES ? undefined : yield* lookFirst(find, shown, maxBytes)
  const place = find()
  try {
    return writeAt(place, shown, { bytes, rev, seen }, baseRev, { overNotText, maxBytes, encoding })
  } finally {
    place.close()
  }
}

function writeAt(
  { at: path, real, pinned }: Place,
  shown: string,
  { bytes, rev, seen }: { readonly bytes: Buffer; readonly rev: string; readonly seen?: Seen },
  baseRev: string | null,
  { overNotText, maxBytes, encoding }: Required<Omit<WriteOptions, "strict">>,
): TextWrite {
  const of = (at: string) => revAt(at, maxBytes)
  const room = openRoom(dirname(path), of, pinned)
  let fd: number | undefined
  try {
    const next = join(room.at, NEXT)
    fd = change(next, (at) => openSync(at, "wx", 0o600))
    writeFileSync(fd, bytes)
    const now = takeAt(path, shown, maxBytes, {}, seen)
    const nowRev = revIn(now)
    const judged = (there: Taken | null) => there && atOnce(judging(there, { encoding }))
    const disk = () => judged(now?.bytes.length ? { ...now, rev: nowRev ?? undefined } : takeAt(path, shown, maxBytes))
    if (nowRev === rev) return { rev }
    if (nowRev !== baseRev) return { conflict: disk() }
    const why = readable.has(`${encoding} ${nowRev}`) ? undefined : disk()?.readOnly
    if (why && !overNotText) throw new TextFileError("FILE_NOT_TEXT", `${shown} is ${WHY_NOT_TEXT[why]}`)
    const locked = now !== null && !writable(path)
    if (locked && process.getuid && now.uid !== process.getuid())
      throw new TextFileError("NOT_ALLOWED", `Rove is not allowed to write ${shown}`)
    fchmodSync(fd, now ? now.mode : 0o666 & ~process.umask())
    const placed: Replaced = now
      ? replaceFile(room, path, { base: nowRev as string, mine: rev, of })
      : { done: placeNew(next, path) }
    if (placed.done) {
      keepReadable(encoding, rev)
      return locked ? { rev, locked } : { rev }
    }
    const conflict = judged(takeAt(path, shown, maxBytes))
    return placed.kept ? { conflict, kept: join(dirname(real), basename(placed.kept)) } : { conflict }
  } finally {
    if (fd !== undefined) closeSync(fd)
    closeRoom(room)
  }
}

export const readTextFile = (root: string, rel: string, maxBytes = TEXT_FILE_MAX_BYTES): DiskText | null =>
  atOnce(reading(() => locate(root, rel), rel, maxBytes))

export const writingFile = (
  root: string,
  rel: string,
  text: string,
  baseRev: string | null,
  options?: WriteOptions,
): Steps<TextWrite> => writing(() => locate(root, rel, options?.strict), rel, text, baseRev, options)

export const writeTextFile = (...args: Parameters<typeof writingFile>): TextWrite => atOnce(writingFile(...args))

export const readingInside = (root: string, real: string, maxBytes: number, how?: ReadHow): Steps<DiskText | null> =>
  reading(() => ({ ...enter(root, real), pinned: true }), real, maxBytes, how)

export const readingAt = (path: string, maxBytes = TEXT_FILE_MAX_BYTES, how?: ReadHow): Steps<DiskText | null> =>
  reading(() => anywhere(path), path, maxBytes, how)

export const readTextAt = (...args: Parameters<typeof readingAt>): DiskText | null => atOnce(readingAt(...args))

export const writingAt = (
  path: string,
  text: string,
  baseRev: string | null,
  options?: WriteOptions,
): Steps<TextWrite> => writing(() => anywhere(path), path, text, baseRev, options)

export const writeTextAt = (...args: Parameters<typeof writingAt>): TextWrite => atOnce(writingAt(...args))
