import { haptic } from "@sma1lboy/rove-ui/haptic.ts"
import { type ClipboardEvent, type DragEvent, type ReactNode, type RefObject, useEffect, useState } from "react"
import { holdReload } from "../desktop/version-reload.ts"
import { t } from "../i18n/index.ts"
import { isTouch } from "../keys/key-hints.ts"
import type { AppModel } from "../model.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { draftKey } from "../terminal/composer/term-drafts.ts"
import { hasNativeAttach, requestNativeAttach } from "../terminal/desktop/native-attach.ts"
import { toast } from "../ui.ts"
import { AttachSheet, AttachTrigger } from "../ui/chat/attach-sheet.tsx"
import { AttachThumbs } from "../ui/chat/attach-thumbs.tsx"
import { ATTACH, type Job, boxAt, nextAttachmentId, openBox, restoreInto, thumbOf } from "./uploads/boxes.ts"
import { storeAttachment } from "./uploads/engine.ts"
import { UploadCanceled, UploadFailure, canRetryUploadError, uploadErrorReason } from "./uploads/errors.ts"
import { dropFile, keepFile, takeFile } from "./uploads/file-cache.ts"
import type { Attachment, Outcome, StoredFile } from "./uploads/types.ts"

export type { Attachment, AttachmentStatus, StoredFile } from "./uploads/types.ts"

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
      <AttachTrigger
        className={props.className}
        title={isTouch() ? undefined : props.title}
        disabled={props.disabled}
        onClick={open}
      >
        {props.children}
      </AttachTrigger>
      {sheet && <AttachSheet onFiles={props.onFiles} onClose={() => setSheet(false)} />}
    </>
  )
}

const LABEL: Record<string, string> = { image: "images", pdf: "pdf" }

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

export const attachBack = (model: AppModel, taskId: string, tabId: string, files: readonly StoredFile[]): void =>
  restoreInto(model, boxAt(`${ATTACH}${draftKey(taskId, tabId)}`), files, taskId)

export function useAttachments(model: AppModel, keepKey?: string, task?: string) {
  const [own] = useState(() => (keepKey ? boxAt(keepKey) : openBox()))
  const box = keepKey ? boxAt(keepKey) : own
  const { list, files, jobs, errors, waits, cache, update, save } = box
  const attachments = useStore(list)

  const patch = (id: string, change: (a: Attachment) => Attachment): void =>
    update((now) => now.map((a) => (a.id === id ? change(a) : a)))

  const forgetFile = (id: string): void => {
    const cached = cache.get(id)
    cache.delete(id)
    if (cached) void cached.finally(() => dropFile(id))
    else void dropFile(id)
  }

  const begin = (id: string, file: File, resume?: { uploadId?: string; offset?: number }): void => {
    const controller = new AbortController()
    let settle: (outcome: Outcome) => void = () => {}
    const settled = new Promise<Outcome>((resolve) => {
      settle = resolve
    })
    const job: Job = { controller, settled, settle }
    jobs.set(id, job)
    errors.delete(id)
    void (async () => {
      try {
        const res = await storeAttachment(model.client, file, task, {
          signal: controller.signal,
          ...(resume && (resume.uploadId || resume.offset) ? { resume } : {}),
          hooks: {
            onProgress: (done, total) =>
              patch(id, (a) =>
                a.path === undefined
                  ? { ...a, size: total, done, status: a.status === "waiting" ? "waiting" : "uploading" }
                  : a,
              ),
            onWaiting: (waiting) =>
              patch(id, (a) =>
                a.path === undefined && a.status !== "failed" ? { ...a, status: waiting ? "waiting" : "uploading" } : a,
              ),
            onPart: (uploadId, offset) => {
              patch(id, (a) => (a.path === undefined ? { ...a, uploadId, offset } : a))
              save()
            },
          },
        })
        if (controller.signal.aborted) {
          settle({ ok: false, removed: true })
          return
        }
        jobs.delete(id)
        files.delete(id)
        forgetFile(id)
        patch(id, (a) => ({
          ...a,
          path: res.path,
          kind: res.kind,
          status: undefined,
          done: a.size ?? file.size,
          error: undefined,
          canRetry: undefined,
          uploadId: undefined,
          offset: undefined,
        }))
        settle({ ok: true, ...res })
      } catch (err) {
        if (controller.signal.aborted || err instanceof UploadCanceled) {
          settle({ ok: false, removed: true })
          return
        }
        jobs.delete(id)
        const reason = uploadErrorReason(err)
        const failure = new UploadFailure(reason)
        errors.set(id, failure)
        const canRetry = canRetryUploadError(err)
        patch(id, (a) => (a.path === undefined ? { ...a, status: "failed", error: reason, canRetry } : a))
        settle({ ok: false, error: failure })
      }
    })()
    patch(id, (a) => ({
      ...a,
      status: "uploading",
      done: resume?.offset,
      error: undefined,
      canRetry: undefined,
    }))
  }

  const finished = (id: string): void => {
    const job = jobs.get(id)
    job?.controller.abort()
    job?.settle({ ok: false, removed: true })
    jobs.delete(id)
    files.delete(id)
    errors.delete(id)
    forgetFile(id)
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: one resume per box, reading the box's own stores
  useEffect(() => {
    if (box.resumeStarted) return
    box.resumeStarted = true
    const pending = list.get().filter((a) => a.path === undefined)
    if (pending.length === 0) return
    for (const rec of pending) {
      void (async () => {
        try {
          const file = await takeFile(rec.id)
          if (!file) {
            const reason = t("attach.needReselect")
            patch(rec.id, (a) =>
              a.path === undefined ? { ...a, status: "failed", error: reason, canRetry: false } : a,
            )
            return
          }
          files.set(rec.id, file)
          if (rec.status === "failed") {
            patch(rec.id, (a) =>
              a.path === undefined
                ? {
                    ...a,
                    status: "failed",
                    error: rec.error ?? t("attach.needReselect"),
                    canRetry: rec.canRetry !== false,
                  }
                : a,
            )
            return
          }
          begin(rec.id, file, { uploadId: rec.uploadId, offset: rec.offset })
        } finally {
          waits.get(rec.id)?.resolve()
          waits.delete(rec.id)
        }
      })()
    }
  }, [])

  const attach = (picked: Iterable<File>): void => {
    for (const file of picked) {
      const id = nextAttachmentId()
      update((now) => [...now, { id, name: file.name, size: file.size, mime: file.type, status: "uploading" }])
      files.set(id, file)
      if (keepKey) cache.set(id, keepFile(id, file))
      void thumbOf(file).then((thumb) => thumb && update((now) => now.map((a) => (a.id === id ? { ...a, thumb } : a))))
      begin(id, file)
    }
  }

  const ready = async (): Promise<readonly Attachment[]> => {
    for (;;) {
      const now = list.get()
      const failed = now.find((a) => a.status === "failed")
      if (failed) throw errors.get(failed.id) ?? new UploadFailure(failed.error ?? t("attach.reason", { reason: "" }))
      const pending = now.filter((a) => a.path === undefined)
      if (pending.length === 0) return now.filter((a) => a.path !== undefined)
      await Promise.all(
        pending.map(async (a) => {
          const gate = waits.get(a.id)
          if (gate) await gate.promise
          const job = jobs.get(a.id)
          if (job) await job.settled
        }),
      )
    }
  }

  const remove = (id: string): void => {
    finished(id)
    update((now) => now.filter((a) => a.id !== id))
  }

  const retry = (id: string): void => {
    const file = files.get(id)
    if (!file) return
    const job = jobs.get(id)
    job?.controller.abort()
    job?.settle({ ok: false, removed: true })
    jobs.delete(id)
    errors.delete(id)
    patch(id, (a) => ({
      ...a,
      status: "uploading",
      done: undefined,
      error: undefined,
      canRetry: undefined,
      uploadId: undefined,
      offset: undefined,
    }))
    begin(id, file)
  }

  const clear = (): void => {
    for (const id of jobs.keys()) finished(id)
    for (const id of files.keys()) forgetFile(id)
    for (const id of cache.keys()) forgetFile(id)
    for (const gate of waits.values()) gate.resolve()
    jobs.clear()
    files.clear()
    errors.clear()
    waits.clear()
    update(() => [])
  }

  const unsaved = attachments.some((a) => !keepKey || a.path === undefined)
  useEffect(() => (unsaved ? holdReload() : undefined), [unsaved])
  const restore = (listFiles: readonly StoredFile[]) => restoreInto(model, box, listFiles, task)
  const uploading = () =>
    list
      .get()
      .filter((a) => a.path === undefined)
      .map((a) => a.name)
  return { attachments, attach, remove, retry, ready, uploading, restore, clear: clear }
}

export function AttachmentThumbs(props: {
  attachments: readonly Attachment[]
  onRemove: (id: string) => void
  onRetry?: (id: string) => void
  returnFocus?: RefObject<HTMLElement | null>
}) {
  return (
    <AttachThumbs
      items={props.attachments.map((a) => {
        const percent = a.size ? Math.min(100, Math.round(((a.done ?? 0) / a.size) * 100)) : 0
        const state = a.path === undefined ? (a.status ?? "uploading") : undefined
        const spinner = a.mime.startsWith("image/")
        const unknown = spinner && (a.done === undefined || state === "restoring")
        const detail =
          state === "waiting"
            ? t("attach.waiting", { percent })
            : state === "uploading" && !unknown
              ? t("attach.uploading", { percent })
              : state === "restoring"
                ? t("attach.restoring")
                : state === "failed"
                  ? a.error
                  : undefined
        return {
          ...a,
          pending: state !== undefined && state !== "failed",
          ...(state ? { state, spinner, ...(unknown ? {} : { progress: percent / 100 }) } : {}),
          ...(detail ? { detail } : {}),
          ...(state === "failed" ? { canRetry: a.canRetry === true } : {}),
        }
      })}
      onRemove={(id) => {
        props.onRemove(id)
        props.returnFocus?.current?.focus({ preventScroll: true })
      }}
      onRetry={props.onRetry}
    />
  )
}
