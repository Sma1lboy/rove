import { haptic } from "@sma1lboy/rove-ui/haptic.ts"
import { type ClipboardEvent, type DragEvent, type ReactNode, type RefObject, useEffect, useState } from "react"
import { holdReload } from "../desktop/version-reload.ts"
import { storeAttachment } from "../kanban/kanban-attach.ts"
import { isTouch } from "../keys/key-hints.ts"
import type { AppModel } from "../model.ts"
import { useNarrow } from "../shell/layout.ts"
import { type Store, createStore, useStore } from "../store.ts"
import { draftHeld, draftKey, onDraftHeld } from "../terminal/composer/term-drafts.ts"
import { hasNativeAttach, requestNativeAttach } from "../terminal/desktop/native-attach.ts"
import { toast } from "../ui.ts"
import { AttachSheet, AttachTrigger } from "../ui/chat/attach-sheet.tsx"
import { AttachThumbs } from "../ui/chat/attach-thumbs.tsx"
import { attachmentRead } from "./transcript-image-store.ts"

export function fileTargets(attach: (files: File[]) => void, onOver?: (over: boolean) => void) {
  const files = (e: DragEvent) => e.dataTransfer.types.includes("Files")
  return {
    drop: {
      onDragEnter: (e: DragEvent) => files(e) && onOver?.(true),
      onDragOver: (e: DragEvent) => {
        if (!files(e)) return
        e.preventDefault()
        onOver?.(true)
      },
      onDragLeave: (e: DragEvent) => {
        const box = e.currentTarget.getBoundingClientRect()
        const inside = e.clientX > box.left && e.clientX < box.right && e.clientY > box.top && e.clientY < box.bottom
        if (!inside) onOver?.(false)
      },
      onDrop: (e: DragEvent) => {
        onOver?.(false)
        if (e.dataTransfer.files.length === 0) return
        e.preventDefault()
        e.stopPropagation()
        attach(Array.from(e.dataTransfer.files))
      },
    },
    onPaste: (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData.files)
      if (!pastesFiles(e.clipboardData.types, e.clipboardData.getData("text/plain"), files)) return
      e.preventDefault()
      attach(files)
    },
  }
}

export function pastesFiles(
  types: readonly string[],
  plain: string,
  files: readonly { readonly type: string }[],
): boolean {
  if (files.length === 0) return false
  const rich = plain.trim() !== "" && (types.includes("text/html") || types.includes("text/rtf"))
  return !(rich && files.every((file) => file.type.startsWith("image/")))
}

export function useFileDrop(attach: (files: File[]) => void) {
  const [over, setOver] = useState(false)
  return { over, ...fileTargets(attach, setOver) }
}

function iosBrowser(): boolean {
  if (typeof navigator === "undefined") return false
  return (
    /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  )
}

export function AttachPicker(props: {
  className: string
  title: string
  disabled?: boolean
  onFiles: (files: File[]) => void
  onError?: (message: string) => void
  children: ReactNode
}) {
  const narrow = useNarrow()
  const [sheet, setSheet] = useState(false)
  const native = hasNativeAttach()
  if (!native && (iosBrowser() || (!narrow && !isTouch()))) {
    return (
      <label className={props.className} title={props.title} data-tp-part="composer-attach">
        {props.children}
        <input
          type="file"
          multiple
          className="sr-only"
          disabled={props.disabled}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? [])
            e.target.value = ""
            if (files.length > 0) props.onFiles(files)
          }}
        />
      </label>
    )
  }
  const open = () => {
    if (props.disabled) return
    haptic()
    const report = props.onError ?? ((message: string) => toast(message, "error"))
    if (requestNativeAttach(props.onFiles, report)) return
    setSheet(true)
  }
  return (
    <>
      <AttachTrigger className={props.className} title={props.title} disabled={props.disabled} onClick={open}>
        {props.children}
      </AttachTrigger>
      {sheet && <AttachSheet onFiles={props.onFiles} onClose={() => setSheet(false)} />}
    </>
  )
}

export interface Attachment {
  readonly id: string
  readonly name: string
  readonly size?: number
  readonly mime: string
  readonly thumb?: string
  readonly path?: string
  readonly kind?: string
}

const LABEL: Record<string, string> = { image: "images", pdf: "pdf" }

export interface StoredFile {
  readonly path: string
  readonly name: string
  readonly kind?: string
}

const storedFile = (path: string, kind?: string): StoredFile => ({
  path,
  name: (path.split("/").pop() ?? path).replace(/^attach-\d{8}-[^-.]+-/, ""),
  kind: kind ?? (/\.(?:png|jpe?g|gif|webp)$/i.test(path) ? "image" : /\.pdf$/i.test(path) ? "pdf" : "file"),
})

export interface Said {
  readonly text: string
  readonly images?: readonly string[]
  readonly files?: readonly string[]
}

export function splitRefs(said: Said): { readonly text: string; readonly files: readonly StoredFile[] } {
  const files: StoredFile[] = []
  const text = said.text.replace(/^(images|pdf|files)\[\d+\]: (\/.+)\n?/gm, (_, label: string, path: string) => {
    files.push(storedFile(path.trim(), label === "images" ? "image" : label === "pdf" ? "pdf" : "file"))
    return ""
  })
  for (const path of [...(said.images ?? []), ...(said.files ?? [])])
    if (!files.some((file) => file.path === path)) files.push(storedFile(path))
  return { text: files.length > 0 ? text.trim() : said.text, files }
}

export function quoteOf(said: Said): string {
  const { text, files } = splitRefs(said)
  return text || files.map((file) => file.name).join(", ")
}

export function withRefs(prompt: string, attachments: readonly Attachment[]): string {
  const stored = attachments.filter((a) => a.path !== undefined)
  if (stored.length === 0) return prompt
  const refs = stored.map((a, i) => `${LABEL[a.kind ?? "image"] ?? "files"}[${i}]: ${a.path}`).join("\n")
  return prompt.trim() ? `${prompt}\n\n${refs}` : refs
}

const THUMB_PX = 112

async function thumbOf(file: File): Promise<string | undefined> {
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

let nextId = 0

const ATTACH = "rove.web.attach."

interface Box {
  readonly list: Store<readonly Attachment[]>
  readonly uploads: Set<Promise<unknown>>
  readonly update: (change: (now: readonly Attachment[]) => readonly Attachment[]) => void
}

function openBox(keepKey?: string): Box {
  const box = keepKey?.startsWith(ATTACH) ? keepKey.slice(ATTACH.length) : ""
  const list = createStore(loadKept(keepKey))
  const save = (): void => {
    if (!keepKey) return
    const kept = draftHeld(box) ? [] : list.get().filter((a) => a.path !== undefined)
    try {
      sessionStorage.setItem(keepKey, JSON.stringify(kept))
    } catch {}
  }
  if (box) onDraftHeld(() => list.get().length > 0 && save())
  const update: Box["update"] = (change) => {
    list.set(change(list.get()))
    save()
  }
  return { list, uploads: new Set(), update }
}

const boxes = new Map<string, Box>()

function boxAt(keepKey: string): Box {
  const box = boxes.get(keepKey) ?? openBox(keepKey)
  boxes.set(keepKey, box)
  return box
}

function restoreInto(model: AppModel, { list, update }: Box, files: readonly StoredFile[], task?: string): void {
  const fresh = files
    .filter((file) => !list.get().some((a) => a.path === file.path))
    .map((file) => ({ id: `${Date.now()}-${nextId++}`, size: undefined, mime: "", ...file }))
  if (fresh.length === 0) return
  update((now) => [...now, ...fresh])
  for (const { id, path, name, kind } of fresh) {
    if (kind !== "image") continue
    const read = attachmentRead(path, task)
    void model.client
      .request<{ base64: string }>(read.op, read.args)
      .then(({ base64 }) =>
        thumbOf(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name, { type: "image/*" })),
      )
      .then((thumb) => thumb && update((now) => now.map((a) => (a.id === id ? { ...a, thumb } : a))))
      .catch(() => {})
  }
}

export const attachBack = (model: AppModel, taskId: string, tabId: string, files: readonly StoredFile[]): void =>
  restoreInto(model, boxAt(`${ATTACH}${draftKey(taskId, tabId)}`), files, taskId)

export function useAttachments(model: AppModel, onError: (message: string) => void, keepKey?: string, task?: string) {
  const shared = keepKey?.startsWith(ATTACH) ? boxAt(keepKey) : undefined
  const [own] = useState(() => shared ?? openBox(keepKey))
  const box = shared ?? own
  const { list, uploads, update } = box
  const attachments = useStore(list)
  const upload = async (file: File): Promise<unknown> => {
    const id = `${Date.now()}-${nextId++}`
    update((now) => [...now, { id, name: file.name, size: file.size, mime: file.type }])
    void thumbOf(file).then((thumb) => thumb && update((now) => now.map((a) => (a.id === id ? { ...a, thumb } : a))))
    try {
      const res = await storeAttachment(model.client, file, task)
      update((now) => now.map((a) => (a.id === id ? { ...a, path: res.path, kind: res.kind } : a)))
    } catch (err) {
      update((now) => now.filter((a) => a.id !== id))
      onError(err instanceof Error ? err.message : String(err))
      return err
    }
  }
  const attach = (files: Iterable<File>): void => {
    for (const file of files) {
      const job = upload(file)
      uploads.add(job)
      void job.finally(() => uploads.delete(job))
    }
  }
  const ready = async (): Promise<readonly Attachment[]> => {
    const failed = (await Promise.all(uploads)).find((err) => err !== undefined)
    if (failed !== undefined) throw failed
    return list.get()
  }
  const remove = (id: string) => update((now) => now.filter((a) => a.id !== id))
  const unsaved = attachments.some((a) => !keepKey || a.path === undefined)
  useEffect(() => (unsaved ? holdReload() : undefined), [unsaved])
  const restore = (files: readonly StoredFile[]) => restoreInto(model, box, files, task)
  const uploading = () =>
    list
      .get()
      .filter((a) => a.path === undefined)
      .map((a) => a.name)
  return { attachments, attach, remove, ready, uploading, restore, clear: () => update(() => []) }
}

export function AttachmentThumbs(props: {
  attachments: readonly Attachment[]
  onRemove: (id: string) => void
  returnFocus?: RefObject<HTMLElement | null>
}) {
  return (
    <AttachThumbs
      items={props.attachments.map((a) => ({ ...a, pending: a.path === undefined }))}
      onRemove={(id) => {
        props.onRemove(id)
        props.returnFocus?.current?.focus({ preventScroll: true })
      }}
    />
  )
}
