import { IconPhotoOff } from "@tabler/icons-react"
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { type ImageLoader, imageLoaderFor } from "./transcript-image-store.ts"
import { LEAVE_MS, closeDialog, dialog } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import * as s from "./ui/transcript.ts"

const RELEASE_GRACE_MS = LEAVE_MS + 100

function ImageDialog({ loader, path, url, name }: { loader: ImageLoader; path: string; url: string; name: string }) {
  useEffect(() => {
    const release = loader.retain(path)
    return () => {
      setTimeout(release, RELEASE_GRACE_MS)
    }
  }, [loader, path])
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

export function ImageRef({
  model,
  path,
  large,
  tiny,
}: { model: AppModel; path: string; large?: boolean; tiny?: boolean }) {
  useLocale()
  const loader = imageLoaderFor(model.client)
  const hostRef = useRef<HTMLElement | null>(null)
  const [cachedPath] = useState(() => (loader.snapshot(path).kind === "ready" ? path : null))
  const subscribe = useCallback((onChange: () => void) => loader.subscribe(path, onChange), [loader, path])
  const getSnapshot = useCallback(() => loader.snapshot(path), [loader, path])
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

  useEffect(() => loader.mount(path, () => hostRef.current), [loader, path])

  const name = path.split("/").pop() ?? path
  if (state.kind === "failed") {
    if (tiny) return null
    return (
      <span
        ref={(el) => {
          hostRef.current = el
        }}
        className={large ? s.CHAT_IMAGE_LARGE_FAILED : s.CHAT_IMAGE_FAILED}
        title={name}
        data-image-state="failed"
      >
        <span className={s.CHAT_IMAGE_FAILED_LABEL}>
          <IconPhotoOff size={14} aria-hidden="true" />
          <span>{t("transcript.imageFailed")}</span>
        </span>
        <Button variant="link" onClick={() => loader.retry(path)}>
          {t("transcript.retry")}
        </Button>
      </span>
    )
  }
  if (state.kind === "loading") {
    return (
      <span
        ref={(el) => {
          hostRef.current = el
        }}
        className={tiny ? s.CHAT_IMAGE_TINY : large ? s.CHAT_IMAGE_LARGE_LOADING : s.CHAT_IMAGE_LOADING}
        data-image-state="loading"
        aria-busy="true"
      />
    )
  }
  const animated = cachedPath !== path
  return (
    <Button
      ref={(el) => {
        hostRef.current = el
      }}
      variant="row"
      className={s.CHAT_IMAGE_OPEN}
      title={name}
      data-image-state="ready"
      onClick={() => dialog.set(<ImageDialog loader={loader} path={path} url={state.url} name={name} />)}
    >
      <img
        src={state.url}
        alt={name}
        className={
          tiny
            ? s.CHAT_IMAGE_TINY
            : large
              ? animated
                ? s.CHAT_IMAGE_LARGE_READY
                : s.CHAT_IMAGE_LARGE
              : animated
                ? s.CHAT_IMAGE_READY
                : s.CHAT_IMAGE
        }
        onError={() => loader.markDecodeFailed(path, state.url)}
      />
    </Button>
  )
}
