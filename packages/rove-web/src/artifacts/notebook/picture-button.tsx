import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"
import { t } from "../../i18n/index.ts"
import { openGalleryFrom } from "../../transcript/transcript-image.tsx"
import * as s from "../../ui/chat/transcript.ts"
import { ON_BLACK, ON_WHITE } from "../../ui/media.ts"

const BACKDROPS = { light: ON_WHITE, dark: ON_BLACK } as const

export function PictureButton(props: {
  src: string
  alt: string
  size?: readonly [number, number] | null
  backdrop?: "light" | "dark" | null
}) {
  const { src, alt, size, backdrop } = props
  const [failed, setFailed] = useState<string | null>(null)
  if (failed === src) return <span className="font-sans text-meta text-destructive">{t("transcript.imageFailed")}</span>
  return (
    <Button
      variant="row"
      className={`${s.CHAT_IMAGE_OPEN} inline-block max-w-full align-bottom`}
      title={alt || undefined}
      onClick={openGalleryFrom}
    >
      <img
        src={src}
        alt={alt}
        width={size?.[0]}
        height={size?.[1]}
        data-gallery=""
        className={`block h-auto max-w-full rounded-item ${backdrop ? BACKDROPS[backdrop] : ""}`}
        onError={() => setFailed(src)}
      />
    </Button>
  )
}
