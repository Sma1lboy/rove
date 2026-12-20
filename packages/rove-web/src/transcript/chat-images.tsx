import type { ReactNode } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { fileHome } from "../browser/file-home.ts"
import type { AppModel } from "../model.ts"
import { mentionOf } from "./mentions.tsx"
import type { ImageRead } from "./transcript-image-store.ts"
import { ImageRef } from "./transcript-image.tsx"

const IMAGE_FILE = /\.(?:png|jpe?g|gif|webp|svg)$/i
const ATTACHMENT = /\/\.rove\/attachments\/[^/]+$/

export function localImageRead(path: string, tasks: readonly TaskRow[], taskId?: string): ImageRead | null {
  if (!IMAGE_FILE.test(path)) return null
  if (ATTACHMENT.test(path)) return { op: "attachment.get", args: { path } }
  const home = fileHome(path, tasks, taskId)
  return home && { op: "file.read", args: { taskId: home.task.id, path: home.rel } }
}

export function renderLocalImage(
  href: string,
  scope: {
    readonly rows: { readonly tasks: readonly TaskRow[] } | null
    readonly model: AppModel
    readonly taskId?: string
  },
  fallback: ReactNode,
): ReactNode | null {
  const hit = mentionOf(href)
  if (hit?.kind !== "file") return null
  const path = hit.id.startsWith("/") ? hit.id : `/${hit.id}`
  const read = localImageRead(path, scope.rows?.tasks ?? [], scope.taskId)
  return read && <ImageRef model={scope.model} path={path} read={read} inline fallback={fallback} />
}
