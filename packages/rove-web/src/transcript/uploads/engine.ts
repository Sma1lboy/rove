import { sha256 } from "@noble/hashes/sha2.js"
import { bytesToHex } from "@noble/hashes/utils.js"
import { BridgeRequestError, type Hello } from "../../bridge.ts"
import {
  MAX_OTHER_RETRIES,
  UploadCanceled,
  UploadProblem,
  isChecksumMismatch,
  isLostSession,
  isNetworkUploadError,
  isTerminalUploadError,
  uploadErrorText,
} from "./errors.ts"

export const MAX_ATTACHMENT_BYTES = 500 * 1024 * 1024
export const PART_BYTES = 1024 * 1024
export const RETRY_MS = [500, 1000, 2000, 4000, 8000, 15000] as const

export interface UploadClient {
  request<T>(op: string, args?: Record<string, unknown>): Promise<T>
  readonly conn?: {
    get(): { readonly state: string; readonly hello: Hello | null }
    subscribe(listener: () => void): () => void
  }
  onOpen?(hook: () => void): () => void
}

export interface UploadHooks {
  onProgress?(done: number, total: number): void
  onWaiting?(waiting: boolean): void
  onPart?(uploadId: string, offset: number): void
}

export interface UploadOptions {
  readonly signal?: AbortSignal
  readonly resume?: { readonly uploadId?: string; readonly offset?: number }
  readonly hooks?: UploadHooks
}

type PartReply = { upload?: string; path?: string; kind?: string; bytes?: number }

function base64(bytes: Uint8Array): string {
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

const later = (fn: () => void, ms: number): number =>
  typeof window !== "undefined" && typeof window.setTimeout === "function"
    ? window.setTimeout(fn, ms)
    : (setTimeout(fn, ms) as unknown as number)

const cancelLater = (id: number): void => {
  if (typeof window !== "undefined" && typeof window.clearTimeout === "function") window.clearTimeout(id)
  else clearTimeout(id as unknown as ReturnType<typeof setTimeout>)
}

function capabilities(client: UploadClient): { readonly resume: boolean; readonly sha256: boolean } {
  const hello = client.conn?.get().hello
  return { resume: hello?.attachments?.resume === true, sha256: hello?.attachments?.sha256 === true }
}

function newUploadId(): string {
  const bytes = new Uint8Array(8)
  const crypto = globalThis.crypto
  if (crypto?.getRandomValues) crypto.getRandomValues(bytes)
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  return bytesToHex(bytes)
}

function throwIfCanceled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new UploadCanceled()
}

function waitForTimer(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve()
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      cancelLater(timer)
      signal?.removeEventListener("abort", finish)
      resolve()
    }
    const timer = later(finish, ms)
    signal?.addEventListener("abort", finish)
  })
}

function waitBeforeRetry(client: UploadClient, ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve()
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      cancelLater(timer)
      signal?.removeEventListener("abort", finish)
      for (const off of offs) {
        try {
          off()
        } catch {}
      }
      resolve()
    }
    const timer = later(finish, ms)
    const offs: (() => void)[] = []
    const conn = client.conn
    if (conn) {
      let closed = conn.get().state !== "open"
      offs.push(
        conn.subscribe(() => {
          const state = conn.get().state
          if (state !== "open") closed = true
          else if (closed) finish()
        }),
      )
    }
    const online = () => finish()
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("online", online)
      offs.push(() => window.removeEventListener?.("online", online))
    }
    const visible = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") finish()
    }
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", visible)
      offs.push(() => document.removeEventListener?.("visibilitychange", visible))
    }
    signal?.addEventListener("abort", finish)
  })
}

async function readBytes(file: File, from: number, to: number): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(from, to).arrayBuffer())
}

async function hashUpTo(file: File, length: number, signal?: AbortSignal) {
  const hash = sha256.create()
  for (let at = 0; at < length; at += PART_BYTES) {
    throwIfCanceled(signal)
    hash.update(await readBytes(file, at, Math.min(at + PART_BYTES, length)))
  }
  return hash
}

async function sendRequest(
  client: UploadClient,
  op: "attachment.put" | "attachment.part",
  args: Record<string, unknown>,
  session: {
    readonly resumable: boolean
    readonly uploadId: string | undefined
    readonly end: number
    readonly size: number
    readonly signal?: AbortSignal
    readonly hooks?: UploadHooks
  },
): Promise<PartReply> {
  for (let attempt = 0, otherTries = 0; ; ) {
    throwIfCanceled(session.signal)
    try {
      const res = await client.request<PartReply>(op, args)
      session.hooks?.onWaiting?.(false)
      return res
    } catch (err) {
      if (session.signal?.aborted) throw new UploadCanceled()
      if (
        op === "attachment.part" &&
        !session.resumable &&
        err instanceof BridgeRequestError &&
        err.code === "BAD_ARGS"
      ) {
        const stands = /stands at (\d+)/.exec(err.message)
        if (stands && session.uploadId && Number(stands[1]) === session.end && session.end < session.size) {
          session.hooks?.onWaiting?.(false)
          return { upload: session.uploadId, bytes: session.end }
        }
      }
      if (isTerminalUploadError(err)) {
        session.hooks?.onWaiting?.(false)
        throw err
      }
      if (isNetworkUploadError(err)) {
        const delay = RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)] ?? RETRY_MS[RETRY_MS.length - 1]!
        attempt++
        session.hooks?.onWaiting?.(true)
        await waitBeforeRetry(client, delay, session.signal)
        continue
      }
      if (otherTries >= MAX_OTHER_RETRIES) {
        session.hooks?.onWaiting?.(false)
        throw err
      }
      const delay = RETRY_MS[Math.min(otherTries, RETRY_MS.length - 1)] ?? RETRY_MS[RETRY_MS.length - 1]!
      otherTries++
      session.hooks?.onWaiting?.(false)
      await waitForTimer(delay, session.signal)
    }
  }
}

async function uploadSession(
  client: UploadClient,
  file: File,
  meta: Record<string, unknown>,
  caps: { readonly resume: boolean; readonly sha256: boolean },
  resume: UploadOptions["resume"],
  hooks: UploadHooks | undefined,
  signal?: AbortSignal,
): Promise<{ path: string; kind: string }> {
  const size = file.size
  if (!caps.resume && size <= PART_BYTES) {
    throwIfCanceled(signal)
    const data = base64(await readBytes(file, 0, size))
    const res = await sendRequest(
      client,
      "attachment.put",
      { ...meta, data },
      { resumable: false, uploadId: undefined, end: size, size, signal, hooks },
    )
    if (res.path !== undefined) return { path: res.path, kind: res.kind ?? "file" }
    throw new UploadProblem("checksum", "upload answered without a path")
  }
  const resumable = caps.resume
  let uploadId = resumable ? (resume?.uploadId ?? newUploadId()) : resume?.uploadId
  let offset = Math.max(0, Math.min(resume?.offset ?? 0, size))
  if (size > 0 && offset >= size) offset = Math.floor((size - 1) / PART_BYTES) * PART_BYTES
  if (!resumable && (!uploadId || offset === 0)) offset = 0
  const wantsHash = caps.sha256
  const hasher = wantsHash ? (offset > 0 ? await hashUpTo(file, offset, signal) : sha256.create()) : undefined
  hooks?.onProgress?.(offset, size)
  if (resumable && uploadId) hooks?.onPart?.(uploadId, offset)
  for (;;) {
    throwIfCanceled(signal)
    const end = Math.min(offset + PART_BYTES, size)
    const last = end === size
    const bytes = await readBytes(file, offset, end)
    const data = base64(bytes)
    const digest = last && hasher ? bytesToHex(hasher.clone().update(bytes).digest()) : undefined
    const args: Record<string, unknown> = {
      ...meta,
      ...(uploadId ? { upload: uploadId } : {}),
      offset,
      data,
      done: last,
      ...(digest ? { sha256: digest } : {}),
    }
    const res = await sendRequest(client, "attachment.part", args, {
      resumable,
      uploadId,
      end,
      size,
      signal,
      hooks,
    })
    if (res.path !== undefined) return { path: res.path, kind: res.kind ?? "file" }
    if (!resumable && res.upload) uploadId = res.upload
    hasher?.update(bytes)
    offset = end
    if (uploadId) hooks?.onPart?.(uploadId, offset)
    hooks?.onProgress?.(offset, size)
  }
}

export async function storeAttachment(
  client: UploadClient,
  file: File,
  task?: string,
  options: UploadOptions = {},
): Promise<{ path: string; kind: string }> {
  if (file.size > MAX_ATTACHMENT_BYTES) throw new UploadProblem("tooLarge")
  const meta = { mime: file.type, name: file.name, ...(task ? { task } : {}) }
  const caps = capabilities(client)
  let resume = options.resume
  let restarts = 0
  for (;;) {
    try {
      return await uploadSession(client, file, meta, caps, resume, options.hooks, options.signal)
    } catch (err) {
      if (err instanceof UploadCanceled || options.signal?.aborted) throw new UploadCanceled()
      const checksum = isChecksumMismatch(err)
      const lost = isLostSession(err) && (caps.resume || resume !== undefined)
      if ((checksum || lost) && restarts === 0) {
        restarts++
        resume = undefined
        options.hooks?.onWaiting?.(false)
        continue
      }
      throw err
    }
  }
}

export async function putAttachment(client: UploadClient, file: File, task?: string): Promise<string> {
  try {
    return (await storeAttachment(client, file, task)).path
  } catch (err) {
    if (err instanceof UploadCanceled) throw err
    throw new Error(uploadErrorText(err, file.name))
  }
}
