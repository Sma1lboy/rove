import { BridgeRequestError } from "../../bridge.ts"
import type { AppModel } from "../../model.ts"
import { type Store, createStore } from "../../store.ts"
import { draftHeld, onDraftHeld } from "../../terminal/composer/term-drafts.ts"
import { signedOut } from "../../unsent/pages.ts"
import { attachmentRead } from "../transcript-image-store.ts"
import { ATTACH, dropFile } from "./file-cache.ts"
import type { Attachment, Outcome, StoredFile } from "./types.ts"

export { ATTACH }
const PENDING = ".pending"
const THUMB_PX = 112

export interface Job {
  readonly controller: AbortController
  readonly settled: Promise<Outcome>
  readonly settle: (outcome: Outcome) => void
}

interface Gate {
  readonly promise: Promise<void>
  readonly resolve: () => void
}

export interface Box {
  readonly kept: boolean
  readonly list: Store<readonly Attachment[]>
  readonly files: Map<string, File>
  readonly jobs: Map<string, Job>
  readonly errors: Map<string, Error>
  readonly waits: Map<string, Gate>
  readonly cache: Map<string, Promise<unknown>>
  readonly update: (change: (now: readonly Attachment[]) => readonly Attachment[]) => void
  readonly save: () => void
  resumeStarted: boolean
}

let nextId = 0

export const nextAttachmentId = (): string => `${Date.now()}-${nextId++}`

export async function thumbOf(file: File): Promise<string | undefined> {
  if (!file.type.startsWith("image/")) return undefined
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, THUMB_PX / Math.min(bitmap.width, bitmap.height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    return canvas.toDataURL("image/webp", 0.8)
  } catch {
    return undefined
  }
}

function loadKept(key: string | undefined): readonly Attachment[] {
  if (!key) return []
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(key) ?? "[]")
    return Array.isArray(raw) ? (raw as Attachment[]) : []
  } catch {
    return []
  }
}

function loadPending(key: string | undefined): readonly Attachment[] {
  if (!key) return []
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(`${key}${PENDING}`) ?? "[]")
    return Array.isArray(raw) ? (raw as Attachment[]) : []
  } catch {
    return []
  }
}

export function openBox(keepKey?: string): Box {
  const box = keepKey?.startsWith(ATTACH) ? keepKey.slice(ATTACH.length) : ""
  const kept = loadKept(keepKey)
  const pending = loadPending(keepKey).map((a): Attachment => ({ ...a, status: "restoring" }))
  const list = createStore<readonly Attachment[]>([...kept, ...pending])
  const waits = new Map<string, Gate>()
  const save = (): void => {
    if (!keepKey || signedOut()) return
    const all = list.get()
    const held = draftHeld(box)
    const keptNow = held ? [] : all.filter((a) => a.path !== undefined)
    const pendingNow = held
      ? []
      : all
          .filter((a) => a.path === undefined)
          .map(({ id, name, size, mime, status, error, canRetry, uploadId, offset }) => ({
            id,
            name,
            size,
            mime,
            status,
            error,
            canRetry,
            uploadId,
            offset,
          }))
    try {
      sessionStorage.setItem(keepKey, JSON.stringify(keptNow))
      if (pendingNow.length > 0) sessionStorage.setItem(`${keepKey}${PENDING}`, JSON.stringify(pendingNow))
      else sessionStorage.removeItem(`${keepKey}${PENDING}`)
    } catch {}
  }
  if (box) onDraftHeld(() => list.get().length > 0 && save())
  const update: Box["update"] = (change) => {
    list.set(change(list.get()))
    save()
  }
  for (const a of pending) {
    let resolve: () => void = () => {}
    const promise = new Promise<void>((done) => {
      resolve = done
    })
    waits.set(a.id, { promise, resolve })
  }
  return {
    kept: Boolean(keepKey),
    list,
    files: new Map(),
    jobs: new Map(),
    errors: new Map(),
    waits,
    cache: new Map(),
    update,
    save,
    resumeStarted: false,
  }
}

const boxes = new Map<string, Box>()

function hasStoredAttachments(keepKey: string): boolean {
  try {
    for (const key of [keepKey, `${keepKey}${PENDING}`]) {
      const raw: unknown = JSON.parse(sessionStorage.getItem(key) ?? "[]")
      if (Array.isArray(raw) && raw.length > 0) return true
    }
  } catch {}
  return false
}

export function boxAt(keepKey: string): Box {
  const held = boxes.get(keepKey)
  if (held) {
    if (
      held.jobs.size === 0 &&
      held.files.size === 0 &&
      held.list.get().length === 0 &&
      hasStoredAttachments(keepKey)
    ) {
      const fresh = openBox(keepKey)
      boxes.set(keepKey, fresh)
      return fresh
    }
    return held
  }
  const box = openBox(keepKey)
  boxes.set(keepKey, box)
  return box
}

export function clearAllBoxes(): void {
  for (const box of boxes.values()) {
    for (const [id, job] of box.jobs) {
      job.controller.abort()
      job.settle({ ok: false, removed: true })
      const cached = box.cache.get(id)
      box.cache.delete(id)
      if (cached) void cached.finally(() => dropFile(id))
      else void dropFile(id)
    }
    for (const id of box.files.keys()) if (!box.jobs.has(id)) void dropFile(id)
    for (const gate of box.waits.values()) gate.resolve()
    box.jobs.clear()
    box.files.clear()
    box.errors.clear()
    box.waits.clear()
    box.cache.clear()
    box.list.set([])
  }
  boxes.clear()
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function")
  window.addEventListener("rove:attachments-cleared", clearAllBoxes)

export function restoreInto(
  model: Pick<AppModel, "client">,
  { list, update }: Box,
  files: readonly StoredFile[],
  task?: string,
  first = false,
): void {
  const fresh = files
    .filter((file, i) => files.findIndex((one) => one.path === file.path) === i)
    .filter((file) => !list.get().some((a) => a.path === file.path))
    .map((file) => ({ id: nextAttachmentId(), size: undefined, mime: "", sentFrom: task, ...file }))
  if (fresh.length === 0) return
  update((now) => (first ? [...fresh, ...now] : [...now, ...fresh]))
  for (const { id, path, name, kind } of fresh) {
    if (kind !== "image") continue
    const read = attachmentRead(path, task)
    void model.client
      .request<{ base64: string }>(read.op, read.args)
      .then(({ base64 }) =>
        thumbOf(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name, { type: "image/*" })),
      )
      .then((thumb) => thumb && update((now) => now.map((a) => (a.id === id ? { ...a, thumb } : a))))
      .catch((err) => {
        if (err instanceof BridgeRequestError && err.code === "NOT_FOUND")
          update((now) => now.map((a) => (a.id === id ? { ...a, gone: true } : a)))
      })
  }
}
