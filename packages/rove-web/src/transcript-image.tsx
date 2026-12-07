import { useEffect, useState } from "react"
import { useBlobUrl } from "./artifact-view.tsx"
import { blobType } from "./artifact.ts"
import type { AppModel } from "./model.ts"
import { closeDialog, dialog } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import * as s from "./ui/transcript.ts"

function ImageDialog({ url, name }: { url: string; name: string }) {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      closeDialog()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  return (
    <div className={s.CHAT_IMAGE_OVERLAY} onMouseDown={(e) => e.target === e.currentTarget && closeDialog()}>
      <dialog open aria-label={name} className={s.CHAT_IMAGE_DIALOG}>
        <img src={url} alt={name} className={s.CHAT_IMAGE_FULL} />
      </dialog>
    </div>
  )
}

export function ImageRef({ model, path, large }: { model: AppModel; path: string; large?: boolean }) {
  const [base64, setBase64] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    model.client.request<{ base64: string }>("attachment.get", { path }).then(
      (file) => live && setBase64(file.base64),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [model, path])
  const url = useBlobUrl(base64, blobType("image", path))
  const name = path.split("/").pop() ?? path
  if (failed) return <span className={s.CHAT_TOOL}>{path}</span>
  if (!url) return <span className={s.CHAT_IMAGE} />
  return <ImageThumb url={url} name={name} large={large} />
}

function ImageThumb({ url, name, large }: { url: string; name: string; large?: boolean }) {
  return (
    <Button
      variant="row"
      className={s.CHAT_IMAGE_OPEN}
      title={name}
      onClick={() => dialog.set(<ImageDialog url={url} name={name} />)}
    >
      <img src={url} alt={name} className={large ? s.CHAT_IMAGE_LARGE : s.CHAT_IMAGE} />
    </Button>
  )
}
