import { createHash } from "node:crypto"
import {
  appendFileSync,
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { dirname, extname, join } from "node:path"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { BridgeError, optInt, optStr, str } from "../../transport/protocol.ts"
import { sessionHome } from "../api.ts"
import { absPath, flag, taskId, text } from "../args.ts"
import type { Args, BridgeApi, OpTable } from "../types.ts"
import { outsideOnOlderRove } from "./older-rove.ts"

export interface AttachmentDeps {
  attachmentsDir(): string
  now(): Date
  nonce(): string
  writeFile(path: string, bytes: Uint8Array): void
  sendToMachine(alias: string, path: string): Promise<string>
}

const ATTACHMENT_TYPES = {
  "image/png": { ext: "png", kind: "image", magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  "image/jpeg": { ext: "jpg", kind: "image", magic: [0xff, 0xd8, 0xff] },
  "image/gif": { ext: "gif", kind: "image", magic: [0x47, 0x49, 0x46, 0x38] },
  "image/webp": { ext: "webp", kind: "image", magic: [0x52, 0x49, 0x46, 0x46] },
  "application/pdf": { ext: "pdf", kind: "pdf", magic: [0x25, 0x50, 0x44, 0x46] },
} as const

type AttachmentMime = keyof typeof ATTACHMENT_TYPES

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024
const PART_FILE_BYTES = 1024 * 1024

const STALE_PART_MS = 24 * 60 * 60 * 1000

function plainExt(name: string | undefined): string {
  return /\.([A-Za-z0-9]{1,10})$/.exec(name ?? "")?.[1]?.toLowerCase() ?? "bin"
}

function plainStem(name: string | undefined): string {
  return (name ?? "")
    .replace(/^.*[\\/]/, "")
    .replace(/\.[^.]*$/, "")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
}

function claimedType(mime: string | undefined, ext: string): AttachmentMime | undefined {
  if (mime !== undefined && Object.hasOwn(ATTACHMENT_TYPES, mime)) return mime as AttachmentMime
  const wanted = ext === "jpeg" ? "jpg" : ext
  return (Object.keys(ATTACHMENT_TYPES) as AttachmentMime[]).find((m) => ATTACHMENT_TYPES[m].ext === wanted)
}

export function matchesMagic(mime: AttachmentMime, bytes: Uint8Array): boolean {
  const { magic } = ATTACHMENT_TYPES[mime]
  if (bytes.length < magic.length || !magic.every((b, i) => bytes[i] === b)) return false
  return mime !== "image/webp" || Buffer.from(bytes.subarray(8, 12)).toString("ascii") === "WEBP"
}

function attachmentTarget(a: Args, deps: AttachmentDeps) {
  const name = optStr(a, "name")
  const ext = plainExt(name)
  const stem = plainStem(name)
  const claimed = claimedType(optStr(a, "mime"), ext)
  const type = claimed ? ATTACHMENT_TYPES[claimed] : { ext, kind: "file" as const }
  const stamp = deps.now().toISOString().slice(0, 10).replaceAll("-", "")
  const path = join(deps.attachmentsDir(), `attach-${stamp}-${deps.nonce()}${stem ? `-${stem}` : ""}.${type.ext}`)
  return { claimed, type, path }
}

export async function copyThere(
  deps: Pick<AttachmentDeps, "sendToMachine">,
  alias: string,
  path: string,
): Promise<string> {
  try {
    return await deps.sendToMachine(alias, path)
  } catch (err) {
    throw new BridgeError("MACHINE_UNREACHABLE", `could not copy the file to ${alias}: ${errorMessage(err)}`)
  }
}

async function pathForAgent(
  a: Args,
  api: { machineOf?(taskId: string): string | undefined },
  deps: AttachmentDeps,
  path: string,
): Promise<string> {
  const task = optStr(a, "task")
  const alias = task !== undefined ? api.machineOf?.(task) : optStr(a, "machine")
  return alias === undefined ? path : copyThere(deps, alias, path)
}

function attachmentBytes(a: Args): Buffer {
  const encoded = str(a, "data")
  if (encoded.length > Math.ceil((MAX_ATTACHMENT_BYTES * 4) / 3) + 4) {
    throw new BridgeError("TOO_LARGE", `attachment is larger than ${MAX_ATTACHMENT_BYTES} bytes`)
  }
  const bytes = Buffer.from(encoded, "base64")
  if (bytes.length === 0) throw new BridgeError("BAD_ARGS", "data is empty")
  if (bytes.length > MAX_ATTACHMENT_BYTES) {
    throw new BridgeError("TOO_LARGE", `attachment is larger than ${MAX_ATTACHMENT_BYTES} bytes`)
  }
  return bytes
}

function headOf(path: string): Uint8Array {
  const head = Buffer.alloc(16)
  const fd = openSync(path, "r")
  try {
    return head.subarray(0, readSync(fd, head, 0, head.length, 0))
  } finally {
    closeSync(fd)
  }
}

function removeStaleParts(dir: string, now: number): void {
  for (const name of readdirSync(dir)) {
    if (!/^upload-[0-9a-f]+\.(?:part|done)$/.test(name)) continue
    const path = join(dir, name)
    const at = statSync(path, { throwIfNoEntry: false })?.mtimeMs
    if (at !== undefined && now - at > STALE_PART_MS) rmSync(path, { force: true })
  }
}

function readRange(path: string, offset: number, length: number): Buffer | undefined {
  if (length === 0) return Buffer.alloc(0)
  const bytes = Buffer.alloc(length)
  const fd = openSync(path, "r")
  try {
    return readSync(fd, bytes, 0, length, offset) === length ? bytes : undefined
  } finally {
    closeSync(fd)
  }
}

function sha256Of(path: string): string {
  const hash = createHash("sha256")
  const bytes = Buffer.alloc(PART_FILE_BYTES)
  const fd = openSync(path, "r")
  try {
    for (;;) {
      const read = readSync(fd, bytes, 0, bytes.length, null)
      if (read === 0) return hash.digest("hex")
      hash.update(bytes.subarray(0, read))
    }
  } finally {
    closeSync(fd)
  }
}

function declaredSha(a: Args): string | undefined {
  const sha = optStr(a, "sha256")
  if (sha === undefined) return undefined
  if (!/^[0-9a-f]{64}$/i.test(sha)) throw new BridgeError("BAD_ARGS", "sha256 must be 64 hex characters")
  return sha.toLowerCase()
}

interface DoneMarker {
  readonly localPath: string
  readonly kind: string
  readonly bytes: number
  readonly sha256?: string
  readonly path?: string
}

function readDone(path: string): DoneMarker | undefined {
  const file = statSync(path, { throwIfNoEntry: false })
  if (!file?.isFile() || file.size > 4096) return undefined
  try {
    const raw: unknown = JSON.parse(readFileSync(path, "utf8"))
    if (!raw || typeof raw !== "object") return undefined
    const mark = raw as Record<string, unknown>
    if (
      typeof mark.localPath !== "string" ||
      typeof mark.kind !== "string" ||
      typeof mark.bytes !== "number" ||
      (mark.path !== undefined && typeof mark.path !== "string") ||
      (mark.sha256 !== undefined && typeof mark.sha256 !== "string")
    )
      return undefined
    return mark as unknown as DoneMarker
  } catch {
    return undefined
  }
}

function writeDone(path: string, mark: DoneMarker): void {
  writeFileSync(path, JSON.stringify(mark), { mode: 0o600 })
}

function imageType(path: string): AttachmentMime {
  const mime = claimedType(undefined, extname(path).slice(1).toLowerCase())
  if (!mime || ATTACHMENT_TYPES[mime].kind !== "image") throw new BridgeError("BAD_ARGS", "path is not an image")
  return mime
}

function imageReply(mime: AttachmentMime, bytes: Buffer) {
  if (!matchesMagic(mime, bytes)) throw new BridgeError("BAD_ARGS", `file is not a ${ATTACHMENT_TYPES[mime].ext} image`)
  return { base64: bytes.toString("base64") }
}

async function imageThere(a: Args, api: BridgeApi) {
  const path = text(a, "path", 4096)
  const mime = imageType(path)
  const file = await api
    .verb<{ base64: string }>("worktree-file", [flag("task-id", taskId(a)), flag("path", path)])
    .catch(outsideOnOlderRove)
  return imageReply(mime, Buffer.from(file.base64, "base64"))
}

export function attachmentOps(deps: AttachmentDeps): OpTable {
  return {
    "attachment.put": {
      kind: "write",
      destructive: false,
      wraps:
        "writes ~/.rove/attachments/<generated name>-<the file's own name> (lib/attachments.ts layout); with `task` on another machine, copies it into that machine's attachments and answers with the path there",
      async run(a, { api }) {
        const target = attachmentTarget(a, deps)
        const bytes = attachmentBytes(a)
        if (target.claimed && !matchesMagic(target.claimed, bytes)) {
          throw new BridgeError("BAD_ARGS", `data is not a ${target.type.ext} file`)
        }
        const sha256 = declaredSha(a)
        if (sha256 !== undefined && createHash("sha256").update(bytes).digest("hex") !== sha256) {
          throw new BridgeError("SHA_MISMATCH", "the uploaded file does not match its checksum")
        }
        deps.writeFile(target.path, bytes)
        const path = await pathForAgent(a, api, deps, target.path)
        return { path, kind: target.type.kind, bytes: bytes.length }
      },
    },

    "attachment.get": {
      kind: "read",
      destructive: false,
      wraps:
        "reads one image in ~/.rove/attachments (real path confined to it, magic bytes checked, 5 MB cap), base64; with `taskId` of a session on another machine, that machine reads it (rove api worktree-file)",
      async run(a, { api }) {
        const task = optStr(a, "taskId")
        if (task !== undefined && (await sessionHome(api, task)) !== undefined) return imageThere(a, api)
        const path = absPath(a, "path")
        const mime = imageType(path)
        let real: string
        let dir: string
        try {
          real = realpathSync(path)
          dir = realpathSync(deps.attachmentsDir())
        } catch {
          throw new BridgeError("NOT_FOUND", "no such attachment")
        }
        if (dirname(real) !== dir) throw new BridgeError("BAD_ARGS", "path is not a stored attachment")
        if (statSync(real).size > MAX_ATTACHMENT_BYTES) {
          throw new BridgeError("TOO_LARGE", `attachment is larger than ${MAX_ATTACHMENT_BYTES} bytes`)
        }
        return imageReply(mime, readFileSync(real))
      },
    },

    "attachment.part": {
      kind: "write",
      destructive: false,
      wraps:
        "appends to ~/.rove/attachments/upload-<id>.part; repeats of a part already written are accepted without appending twice; the last part checks its SHA-256 when given, renames it as attachment.put names a file and remembers the result under upload-<id>.done",
      async run(a, { api }) {
        const dir = deps.attachmentsDir()
        const offset = optInt(a, "offset", 0, MAX_UPLOAD_BYTES) ?? 0
        const given = optStr(a, "upload")
        if (given !== undefined && !/^[0-9a-f]{8,32}$/.test(given))
          throw new BridgeError("BAD_ARGS", "upload is not an id")
        const upload = given ?? deps.nonce()
        const part = join(dir, `upload-${upload}.part`)
        const donePath = join(dir, `upload-${upload}.done`)
        const sha256 = declaredSha(a)
        const bytes = attachmentBytes(a)
        const done = given === undefined ? undefined : readDone(donePath)
        if (done && statSync(part, { throwIfNoEntry: false }) === undefined) {
          if (done.path !== undefined) return { path: done.path, kind: done.kind, bytes: done.bytes }
          const path = await pathForAgent(a, api, deps, done.localPath)
          writeDone(donePath, { ...done, path })
          return { path, kind: done.kind, bytes: done.bytes }
        }
        let have = statSync(part, { throwIfNoEntry: false })?.size
        if (given === undefined || (have === undefined && offset === 0)) {
          mkdirSync(dir, { recursive: true, mode: 0o700 })
          removeStaleParts(dir, deps.now().getTime())
          writeFileSync(part, "", { mode: 0o600, flag: "wx" })
          have = 0
        }
        if (have === undefined) throw new BridgeError("BAD_ARGS", "no such upload")
        if (have > offset && have <= offset + bytes.length) {
          const already = readRange(part, offset, have - offset)
          if (!already?.equals(bytes.subarray(0, have - offset)))
            throw new BridgeError("BAD_ARGS", `the upload stands at ${have}, not ${offset}`)
          const rest = bytes.subarray(have - offset)
          if (rest.length > 0) appendFileSync(part, rest)
        } else if (have === offset) {
          appendFileSync(part, bytes)
        } else {
          throw new BridgeError("BAD_ARGS", `the upload stands at ${have}, not ${offset}`)
        }
        const total = statSync(part).size
        if (total > MAX_UPLOAD_BYTES) {
          rmSync(part, { force: true })
          throw new BridgeError("TOO_LARGE", `attachment is larger than ${MAX_UPLOAD_BYTES} bytes`)
        }
        if (a.done !== true) return { upload, bytes: total }
        const target = attachmentTarget(a, deps)
        if (target.claimed && !matchesMagic(target.claimed, headOf(part))) {
          rmSync(part, { force: true })
          throw new BridgeError("BAD_ARGS", `data is not a ${target.type.ext} file`)
        }
        if (sha256 !== undefined && sha256Of(part) !== sha256) {
          rmSync(part, { force: true })
          throw new BridgeError("SHA_MISMATCH", "the uploaded file does not match its checksum")
        }
        renameSync(part, target.path)
        const mark: DoneMarker = {
          localPath: target.path,
          kind: target.type.kind,
          bytes: total,
          ...(sha256 === undefined ? {} : { sha256 }),
        }
        writeDone(donePath, mark)
        const path = await pathForAgent(a, api, deps, target.path)
        if (path !== target.path) writeDone(donePath, { ...mark, path })
        return { path, kind: target.type.kind, bytes: total }
      },
    },
  }
}
