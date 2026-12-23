import { type ReactNode, Suspense, lazy } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { mediaKind } from "../artifacts/artifact.ts"
import { fileHome } from "../browser/file-home.ts"
import { requireChunk } from "../lib/chunk-load.ts"
import type { AppModel } from "../model.ts"
import { MEDIA_BOX_AUDIO, MEDIA_BOX_CHAT, MEDIA_CHAT } from "../ui/media.ts"
import { mentionOf } from "./mentions.tsx"
import { type ImageRead, attachmentRead } from "./transcript-image-store.ts"
import { ImageRef } from "./transcript-image.tsx"

type PlayerProps = Parameters<typeof import("../artifacts/media.tsx").LocalMedia>[0]
const LinkOnly = ({ fallback }: PlayerProps) => fallback ?? null
const LocalMedia = lazy(() =>
  requireChunk(import("../artifacts/media.tsx")).then(
    (m) => ({ default: m.LocalMedia }),
    () => ({ default: LinkOnly }),
  ),
)

export function ChatMedia(props: PlayerProps) {
  const waiting = (
    <span className={MEDIA_CHAT} data-media="asking">
      <span className={props.kind === "video" ? MEDIA_BOX_CHAT : MEDIA_BOX_AUDIO} aria-busy="true" />
      {props.fallback}
    </span>
  )
  return (
    <Suspense fallback={waiting}>
      <LocalMedia {...props} />
    </Suspense>
  )
}

const IMAGE_FILE = /\.(?:png|jpe?g|gif|webp|svg)$/i
const ATTACHMENT = /\/\.rove\/attachments\/[^/]+$/

export function localImageRead(path: string, tasks: readonly TaskRow[], taskId?: string): ImageRead | null {
  if (!IMAGE_FILE.test(path)) return null
  if (ATTACHMENT.test(path)) return attachmentRead(path, taskId)
  const home = fileHome(path, tasks, taskId)
  return home && { op: "file.read", args: { taskId: home.task.id, path: home.rel } }
}

export function renderLocalFile(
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
  const tasks = scope.rows?.tasks ?? []
  const media = mediaKind(path)
  if (media) {
    const home = fileHome(path, tasks, scope.taskId)
    const source = home ? { taskId: home.task.id, path: home.rel } : scope.taskId && { taskId: scope.taskId, path }
    if (!source) return null
    return (
      <ChatMedia
        key={`${source.taskId}\0${source.path}`}
        client={scope.model.client}
        source={source}
        kind={media}
        fallback={fallback}
      />
    )
  }
  const read = localImageRead(path, tasks, scope.taskId)
  return read && <ImageRef model={scope.model} path={path} read={read} inline fallback={fallback} />
}
