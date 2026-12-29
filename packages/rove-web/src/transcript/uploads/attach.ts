import { type Box, type Job, nextAttachmentId, thumbOf } from "./boxes.ts"
import { type UploadClient, storeAttachment } from "./engine.ts"
import { UploadCanceled, UploadFailure, canRetryUploadError, uploadErrorReason } from "./errors.ts"
import { dropFile, keepFile } from "./file-cache.ts"
import type { Attachment, Outcome } from "./types.ts"

export function uploadsInto(client: UploadClient, box: Box, task?: string) {
  const { files, jobs, errors, cache, update, save } = box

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
        const res = await storeAttachment(client, file, task, {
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

  const attach = (picked: Iterable<File>): void => {
    for (const file of picked) {
      const id = nextAttachmentId()
      update((now) => [...now, { id, name: file.name, size: file.size, mime: file.type, status: "uploading" }])
      files.set(id, file)
      if (box.kept) cache.set(id, keepFile(id, file))
      void thumbOf(file).then((thumb) => thumb && update((now) => now.map((a) => (a.id === id ? { ...a, thumb } : a))))
      begin(id, file)
    }
  }

  return { patch, forgetFile, begin, attach }
}
