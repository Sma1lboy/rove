import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type ReactNode, useState } from "react"
import { t } from "../../i18n/index.ts"
import * as s from "../../ui/chat/transcript.ts"
import { openGalleryFrom } from "../transcript-image.tsx"

const allowed = new Set<string>()

export function ExternalImage({ src, alt, fallback }: { src: string; alt: string; fallback: ReactNode }) {
  const [on, setOn] = useState(() => allowed.has(src))
  const [failed, setFailed] = useState(false)
  if (failed) return fallback
  const host = (() => {
    try {
      return new URL(src).host
    } catch {
      return src
    }
  })()
  if (!on)
    return (
      <Button
        variant="row"
        className={s.CHAT_IMAGE_EXTERNAL}
        title={src}
        data-image-state="external"
        onClick={() => {
          allowed.add(src)
          setOn(true)
        }}
      >
        <Icon name="world" size="md" />
        <span className={s.CHAT_IMAGE_EXTERNAL_HOST}>{t("transcript.imageFrom", { host })}</span>
        <span className={s.CHAT_IMAGE_EXTERNAL_LOAD}>{t("transcript.imageLoad")}</span>
      </Button>
    )
  return (
    <Button
      variant="row"
      className={s.CHAT_IMAGE_INLINE_OPEN}
      title={alt || src}
      data-image-state="ready"
      onClick={openGalleryFrom}
    >
      <img
        src={src}
        alt={alt || host}
        referrerPolicy="no-referrer"
        data-gallery=""
        className={s.CHAT_IMAGE_INLINE_READY}
        onError={() => setFailed(true)}
      />
    </Button>
  )
}
