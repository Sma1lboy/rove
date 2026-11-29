/** File attachments for a message: stored on the Mac by `attachment.put`, referenced like the TUI composer does. */

import { type ClipboardEvent, type DragEvent, type ReactNode, useRef, useState } from "react"
import { storeAttachment } from "./kanban-attach.ts"
import type { AppModel } from "./model.ts"
import { AttachThumbs } from "./ui/attach-thumbs.tsx"

/**
 * Drop a file on the box (a photo dragged in from another app on a phone, too), or paste one into its field; text
 * drags and pastes pass through. `onOver` says whether files are held over the box.
 */
export function fileTargets(attach: (files: File[]) => void, onOver?: (over: boolean) => void) {
  const files = (e: DragEvent) => e.dataTransfer.types.includes("Files")
  return {
    drop: {
      onDragEnter: (e: DragEvent) => files(e) && onOver?.(true),
      onDragOver: (e: DragEvent) => {
        if (!files(e)) return
        // Without this the page takes the drop and opens the file.
        e.preventDefault()
        onOver?.(true)
      },
      // Leaving for a child also fires dragleave: only a pointer outside the box ends the hover.
      onDragLeave: (e: DragEvent) => {
        const box = e.currentTarget.getBoundingClientRect()
        const inside = e.clientX > box.left && e.clientX < box.right && e.clientY > box.top && e.clientY < box.bottom
        if (!inside) onOver?.(false)
      },
      onDrop: (e: DragEvent) => {
        onOver?.(false)
        if (e.dataTransfer.files.length === 0) return
        e.preventDefault()
        // The terminal pane around a session's composer would also type the files' paths into the engine.
        e.stopPropagation()
        attach(Array.from(e.dataTransfer.files))
      },
    },
    onPaste: (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData.files)
      if (files.length === 0) return
      e.preventDefault()
      attach(files)
    },
  }
}

/** `fileTargets` plus whether files are held over the box, for its drop ring. */
export function useFileDrop(attach: (files: File[]) => void) {
  const [over, setOver] = useState(false)
  return { over, ...fileTargets(attach, setOver) }
}

/** A label that opens the system file picker (the phone's photo library): `children` is what it shows. */
export function AttachPicker(props: {
  className: string
  title: string
  disabled?: boolean
  onFiles: (files: File[]) => void
  children: ReactNode
}) {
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

export interface Attachment {
  readonly id: string
  readonly name: string
  readonly size: number
  readonly mime: string
  /** A small copy of an image, kept with the draft so it shows again after a reload. */
  readonly thumb?: string
  /** Where the Mac stored it; absent while it uploads. */
  readonly path?: string
  readonly kind?: string
}

const LABEL: Record<string, string> = { image: "images", pdf: "pdf" }

/** `images[0]: /path` lines, as the TUI appends them to the first prompt; a file that is neither image nor PDF is `files[N]`. */
export function withRefs(prompt: string, attachments: readonly Attachment[]): string {
  const stored = attachments.filter((a) => a.path !== undefined)
  if (stored.length === 0) return prompt
  const refs = stored.map((a, i) => `${LABEL[a.kind ?? "image"] ?? "files"}[${i}]: ${a.path}`).join("\n")
  return `${prompt}\n\n${refs}`
}

/** Twice the 56px block, for a dense screen. */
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
    // An image the browser cannot decode still attaches; its block shows the extension.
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

/**
 * Dropped or pasted files. A file shows at once and uploads behind
 * it; a refusal goes to `onError`. With `keepKey` the stored ones survive a reload of this browser tab.
 * `task` is the task whose agent reads them, which may be on another machine.
 */
export function useAttachments(model: AppModel, onError: (message: string) => void, keepKey?: string, task?: string) {
  const [attachments, setAttachments] = useState<readonly Attachment[]>(() => loadKept(keepKey))
  // The list as of the last change, for `ready` to read after an upload lands and before React renders it.
  const list = useRef(attachments)
  const uploads = useRef(new Set<Promise<void>>())
  const update = (change: (now: readonly Attachment[]) => readonly Attachment[]): void => {
    list.current = change(list.current)
    setAttachments(list.current)
    if (!keepKey) return
    try {
      sessionStorage.setItem(keepKey, JSON.stringify(list.current.filter((a) => a.path !== undefined)))
    } catch {
      // Storage blocked or full: the attachments just do not survive a reload.
    }
  }
  const upload = async (file: File): Promise<void> => {
    const id = `${Date.now()}-${nextId++}`
    const thumb = await thumbOf(file)
    update((now) => [...now, { id, name: file.name, size: file.size, mime: file.type, ...(thumb ? { thumb } : {}) }])
    try {
      const res = await storeAttachment(model.client, file, task)
      update((now) => now.map((a) => (a.id === id ? { ...a, path: res.path, kind: res.kind } : a)))
    } catch (err) {
      update((now) => now.filter((a) => a.id !== id))
      onError(err instanceof Error ? err.message : String(err))
    }
  }
  const attach = (files: Iterable<File>): void => {
    for (const file of files) {
      const job = upload(file)
      uploads.current.add(job)
      void job.finally(() => uploads.current.delete(job))
    }
  }
  /** The attachments once every upload in flight has landed: what a send waits for. */
  const ready = async (): Promise<readonly Attachment[]> => {
    await Promise.all(uploads.current)
    return list.current
  }
  const remove = (id: string) => update((now) => now.filter((a) => a.id !== id))
  return { attachments, attach, remove, ready, clear: () => update(() => []) }
}

/** The attached files as small previews; a click on × drops one. */
export function AttachmentThumbs(props: { attachments: readonly Attachment[]; onRemove: (id: string) => void }) {
  return (
    <AttachThumbs
      items={props.attachments.map((a) => ({ ...a, pending: a.path === undefined }))}
      onRemove={props.onRemove}
    />
  )
}
