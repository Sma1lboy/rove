/**
 * Stored attachments (`attachment.*`): files a client uploads for an agent to read, kept in `~/.rove/attachments`,
 * and the one read back, an image for the Chat tab's preview.
 */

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
import { errorMessage } from "@sma1lboy/rove-core/lib/error-message.ts"
import { BridgeError, optInt, optStr, str } from "../protocol.ts"
import { absPath } from "./args.ts"
import type { Args, OpTable } from "./types.ts"

/** Everything with side effects, injectable for tests. */
export interface AttachmentDeps {
  attachmentsDir(): string
  now(): Date
  nonce(): string
  writeFile(path: string, bytes: Uint8Array): void
  /** Copies a stored file to a registered machine; resolves to its path there. */
  sendToMachine(alias: string, path: string): Promise<string>
}

/** The types an engine reads as an image or a PDF: stored only when the bytes start like one. Any other file is stored as it is. */
const ATTACHMENT_TYPES = {
  "image/png": { ext: "png", kind: "image", magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  "image/jpeg": { ext: "jpg", kind: "image", magic: [0xff, 0xd8, 0xff] },
  "image/gif": { ext: "gif", kind: "image", magic: [0x47, 0x49, 0x46, 0x38] },
  "image/webp": { ext: "webp", kind: "image", magic: [0x52, 0x49, 0x46, 0x46] },
  "application/pdf": { ext: "pdf", kind: "pdf", magic: [0x25, 0x50, 0x44, 0x46] },
} as const

type AttachmentMime = keyof typeof ATTACHMENT_TYPES

/** Raw bytes of one frame; base64 plus the frame stays well under the socket's 8 MiB cap. */
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024

/** A whole file sent in parts (`attachment.part`). */
export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024

/** An upload nobody finished: its part file goes when the next upload starts. */
const STALE_PART_MS = 24 * 60 * 60 * 1000

/** The extension a file keeps on disk: its own when it is a plain one, never a path. */
function plainExt(name: string | undefined): string {
  return /\.([A-Za-z0-9]{1,10})$/.exec(name ?? "")?.[1]?.toLowerCase() ?? "bin"
}

/** The file's own name without its extension, cut down to what is safe in a path and needs no quoting in a shell. */
function plainStem(name: string | undefined): string {
  return (name ?? "")
    .replace(/^.*[\\/]/, "")
    .replace(/\.[^.]*$/, "")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
}

/** The image/PDF type a file claims, by its mime or else its extension. */
function claimedType(mime: string | undefined, ext: string): AttachmentMime | undefined {
  if (mime !== undefined && Object.hasOwn(ATTACHMENT_TYPES, mime)) return mime as AttachmentMime
  const wanted = ext === "jpeg" ? "jpg" : ext
  return (Object.keys(ATTACHMENT_TYPES) as AttachmentMime[]).find((m) => ATTACHMENT_TYPES[m].ext === wanted)
}

/** Does `bytes` start like the declared type? A phone's label is not evidence. */
export function matchesMagic(mime: AttachmentMime, bytes: Uint8Array): boolean {
  const { magic } = ATTACHMENT_TYPES[mime]
  if (bytes.length < magic.length || !magic.every((b, i) => bytes[i] === b)) return false
  // RIFF is also WAV/AVI; WebP names itself at byte 8.
  return mime !== "image/webp" || Buffer.from(bytes.subarray(8, 12)).toString("ascii") === "WEBP"
}

/** Where a file is stored and what it claims to be, from its `name` and `mime`. */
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

/**
 * The path the agent reads the stored file at: on the machine `task` lives on or `machine` names
 * when that is another one, where the file is copied first.
 */
async function pathForAgent(
  a: Args,
  api: { machineOf?(taskId: string): string | undefined },
  deps: AttachmentDeps,
  path: string,
): Promise<string> {
  const task = optStr(a, "task")
  const alias = task !== undefined ? api.machineOf?.(task) : optStr(a, "machine")
  if (alias === undefined) return path
  try {
    return await deps.sendToMachine(alias, path)
  } catch (err) {
    throw new BridgeError("MACHINE_UNREACHABLE", `could not copy the file to ${alias}: ${errorMessage(err)}`)
  }
}

/** The bytes of one frame's `data`. */
function attachmentBytes(a: Args): Buffer {
  const encoded = str(a, "data")
  // Bound the work before decoding: base64 is 4 bytes per 3.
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

/** Enough of a file's start to read its magic number. */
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
    if (!/^upload-[0-9a-f]+\.part$/.test(name)) continue
    const path = join(dir, name)
    const at = statSync(path, { throwIfNoEntry: false })?.mtimeMs
    if (at !== undefined && now - at > STALE_PART_MS) rmSync(path, { force: true })
  }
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
        deps.writeFile(target.path, bytes)
        const path = await pathForAgent(a, api, deps, target.path)
        return { path, kind: target.type.kind, bytes: bytes.length }
      },
    },

    "attachment.get": {
      kind: "read",
      destructive: false,
      wraps: "reads one image in ~/.rove/attachments (real path confined to it, magic bytes checked, 5 MB cap), base64",
      async run(a) {
        const path = absPath(a, "path")
        const mime = claimedType(undefined, extname(path).slice(1).toLowerCase())
        if (!mime || ATTACHMENT_TYPES[mime].kind !== "image") throw new BridgeError("BAD_ARGS", "path is not an image")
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
        const bytes = readFileSync(real)
        if (!matchesMagic(mime, bytes))
          throw new BridgeError("BAD_ARGS", `file is not a ${ATTACHMENT_TYPES[mime].ext} image`)
        return { base64: bytes.toString("base64") }
      },
    },

    "attachment.part": {
      kind: "write",
      destructive: false,
      wraps: "appends to ~/.rove/attachments/upload-<id>.part; the last part renames it as attachment.put names a file",
      async run(a, { api }) {
        const dir = deps.attachmentsDir()
        const offset = optInt(a, "offset", 0, MAX_UPLOAD_BYTES) ?? 0
        const given = optStr(a, "upload")
        if (given !== undefined && !/^[0-9a-f]{8,32}$/.test(given))
          throw new BridgeError("BAD_ARGS", "upload is not an id")
        const upload = given ?? deps.nonce()
        const part = join(dir, `upload-${upload}.part`)
        const bytes = attachmentBytes(a)
        if (given === undefined) {
          mkdirSync(dir, { recursive: true, mode: 0o700 })
          removeStaleParts(dir, deps.now().getTime())
          writeFileSync(part, "", { mode: 0o600, flag: "wx" })
        }
        const have = statSync(part, { throwIfNoEntry: false })?.size
        if (have === undefined) throw new BridgeError("BAD_ARGS", "no such upload")
        // A part sent twice, or out of turn, must not land in the file.
        if (have !== offset) throw new BridgeError("BAD_ARGS", `the upload stands at ${have}, not ${offset}`)
        const total = have + bytes.length
        if (total > MAX_UPLOAD_BYTES) {
          rmSync(part)
          throw new BridgeError("TOO_LARGE", `attachment is larger than ${MAX_UPLOAD_BYTES} bytes`)
        }
        appendFileSync(part, bytes)
        if (a.done !== true) return { upload, bytes: total }
        const target = attachmentTarget(a, deps)
        if (target.claimed && !matchesMagic(target.claimed, headOf(part))) {
          rmSync(part)
          throw new BridgeError("BAD_ARGS", `data is not a ${target.type.ext} file`)
        }
        renameSync(part, target.path)
        const path = await pathForAgent(a, api, deps, target.path)
        return { path, kind: target.type.kind, bytes: total }
      },
    },
  }
}
