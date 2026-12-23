import type { DiskText, TaskRow, TextWrite } from "rove-bridge/protocol"
import { artifactKind, isMedia } from "../artifacts/artifact.ts"
import { fileViewKey } from "../artifacts/file-view-state.ts"
import type { TextSource } from "../editor/text-doc.ts"
import type { AppModel } from "../model.ts"
import { createStore } from "../store.ts"

export interface FileSource extends TextSource {
  path(): string
}

export const savedFiles = createStore<ReadonlyMap<string, string>>(new Map())

export function canEdit(path: string, task: TaskRow | undefined): boolean {
  const kind = artifactKind(path)
  return path !== "." && kind !== "image" && kind !== "pdf" && !isMedia(kind) && !task?.repo.startsWith("ssh://")
}

export function fileSource(model: AppModel, taskId: string, path: string): FileSource {
  let full = path
  return {
    key: `file:${fileViewKey(taskId, path)}`,
    name: path.slice(path.lastIndexOf("/") + 1),
    path: () => full,
    async read(known) {
      type Reply = { path: string; file: DiskText | "unchanged" | null }
      const got = await model.client.request<Reply>("files.text", { taskId, path, ...(known ? { known } : {}) })
      full = got.path
      return got.file
    },
    async write(text, base, force) {
      const params = { taskId, path, text, ...(base === null ? {} : { base }), ...(force ? { force } : {}) }
      const done = await model.client.request<TextWrite>("files.save", params)
      if ("rev" in done) savedFiles.set(new Map(savedFiles.get()).set(fileViewKey(taskId, path), done.rev))
      return done
    },
  }
}
