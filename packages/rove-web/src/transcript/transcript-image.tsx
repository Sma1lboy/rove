import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import {
  type MouseEvent,
  type ReactNode,
  createContext,
  lazy,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { fileByHand } from "../files/cut-short.ts"
import { t, useLocale } from "../i18n/index.ts"
import { requireChunk } from "../lib/chunk-load.ts"
import { isMachineAway, useMachineRetry } from "../machines/machine-away.ts"
import type { AppModel } from "../model.ts"
import { dialog } from "../ui.ts"
import * as s from "../ui/chat/transcript.ts"
import type { GallerySlide } from "./image-gallery.tsx"
import { type ImageRead, findScrollContainer, imageKey, imageLoaderFor } from "./transcript-image-store.ts"

const ImageGallery = lazy(() => requireChunk(import("./image-gallery.tsx")).then((m) => ({ default: m.ImageGallery })))

export const openSlides = (slides: readonly GallerySlide[], index: number): void =>
  dialog.set(<ImageGallery slides={slides} index={index} />)

export function openGallery(from: HTMLImageElement): void {
  const scope = findScrollContainer(from) ?? document
  const shown = [...scope.querySelectorAll<HTMLImageElement>("img[data-gallery]")].filter(
    (img) => img === from || (img.complete && img.naturalWidth > 0),
  )
  if (!shown.includes(from)) shown.splice(0, shown.length, from)
  openSlides(
    shown.map((img) => ({ src: img.currentSrc || img.src, alt: img.alt })),
    shown.indexOf(from),
  )
}

export const openGalleryFrom = (e: MouseEvent<HTMLElement>) => {
  const img = e.currentTarget.querySelector("img")
  if (img) openGallery(img)
}

export const InsideLink = createContext(false)

export function ImageRef({
  model,
  path,
  read,
  large,
  tiny,
  inline,
  fallback,
  reloadAt,
}: {
  model: AppModel
  path: string
  read?: ImageRead
  large?: boolean
  tiny?: boolean
  inline?: boolean
  fallback?: ReactNode
  reloadAt?: string
}) {
  useLocale()
  const loader = imageLoaderFor(model.client)
  const key = imageKey(path, read)
  const hostRef = useRef<HTMLElement | null>(null)
  const [cachedKey] = useState(() => (loader.snapshot(key).kind === "ready" ? key : null))
  const subscribe = useCallback((onChange: () => void) => loader.subscribe(key, onChange), [loader, key])
  const getSnapshot = useCallback(() => loader.snapshot(key), [loader, key])
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

  const readRef = useRef(read)
  readRef.current = read
  useEffect(() => loader.mount(key, () => hostRef.current, readRef.current), [loader, key])
  const linked = useContext(InsideLink)
  useEffect(() => {
    if (reloadAt !== undefined) loader.refresh(key)
  }, [loader, key, reloadAt])

  useMachineRetry(state.kind === "failed" && isMachineAway(state) && state, () => loader.retry(key))

  const name = path.split("/").pop() ?? path
  if (state.kind === "failed") {
    if (fallback !== undefined) return fallback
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
          <Icon name="photo-off" />
          <span>{t("transcript.imageFailed")}</span>
        </span>
        <Button
          variant="link"
          onClick={() => {
            fileByHand(path)
            loader.retry(key)
          }}
        >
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
        className={
          tiny
            ? s.CHAT_IMAGE_TINY
            : inline
              ? s.CHAT_IMAGE_INLINE_LOADING
              : large
                ? s.CHAT_IMAGE_LARGE_LOADING
                : s.CHAT_IMAGE_LOADING
        }
        data-image-state="loading"
        aria-busy="true"
      />
    )
  }
  const animated = cachedKey !== key
  const picture = (
    <img
      src={state.url}
      alt={name}
      data-gallery={tiny ? undefined : ""}
      className={
        tiny
          ? s.CHAT_IMAGE_TINY
          : large
            ? animated
              ? s.CHAT_IMAGE_LARGE_READY
              : s.CHAT_IMAGE_LARGE
            : inline
              ? animated
                ? s.CHAT_IMAGE_INLINE_READY
                : s.CHAT_IMAGE_INLINE
              : animated
                ? s.CHAT_IMAGE_READY
                : s.CHAT_IMAGE
      }
      onError={() => loader.markDecodeFailed(key, state.url)}
    />
  )
  const host = (el: HTMLElement | null) => {
    hostRef.current = el
  }
  if (linked)
    return (
      <span ref={host} className={inline ? s.CHAT_IMAGE_INLINE_OPEN : s.CHAT_IMAGE_OPEN} data-image-state="ready">
        {picture}
      </span>
    )
  return (
    <Button
      ref={host}
      variant="row"
      className={inline ? s.CHAT_IMAGE_INLINE_OPEN : s.CHAT_IMAGE_OPEN}
      title={name}
      data-image-state="ready"
      onClick={openGalleryFrom}
    >
      {picture}
    </Button>
  )
}
