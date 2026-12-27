import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { useRef } from "react"
import Lightbox from "yet-another-react-lightbox"
import Counter from "yet-another-react-lightbox/plugins/counter"
import Zoom from "yet-another-react-lightbox/plugins/zoom"
import "yet-another-react-lightbox/plugins/counter.css"
import "yet-another-react-lightbox/styles.css"
import { t } from "../i18n/index.ts"
import { closeDialog } from "../ui.ts"
import { IMAGE_VIEWER } from "../ui/chat/transcript.ts"

export interface GallerySlide {
  readonly src: string
  readonly alt: string
}

const icon = (name: IconName) => () => <Icon name={name} size="md" />

export function ImageGallery({ slides, index }: { slides: readonly GallerySlide[]; index: number }) {
  const from = useRef({ x: 0, y: 0 })
  const dragged = useRef(false)
  const lightbox = (
    <Lightbox
      open
      close={() => {
        console.log("Q close dragged", dragged.current)
        if (!dragged.current) closeDialog()
        dragged.current = false
      }}
      slides={slides.map((slide) => ({ src: slide.src, alt: slide.alt }))}
      index={index}
      className={IMAGE_VIEWER}
      plugins={slides.length > 1 ? [Counter, Zoom] : [Zoom]}
      carousel={{ finite: true, preload: 1 }}
      controller={{ closeOnBackdropClick: true, closeOnPullDown: true }}
      zoom={{ scrollToZoom: true, maxZoomPixelRatio: 4 }}
      render={{
        buttonClose: () => (
          <Button
            key="close"
            variant="row"
            className="yarl__button"
            data-nav="close"
            aria-label={t("transcript.galleryClose")}
            title={t("transcript.galleryClose")}
            onClick={closeDialog}
          >
            <Icon name="close" size="md" />
          </Button>
        ),
        iconPrev: icon("chevron-left"),
        iconNext: icon("chevron-right"),
        iconZoomIn: icon("zoom-in"),
        iconZoomOut: icon("zoom-out"),
        ...(slides.length < 2 ? { buttonPrev: () => null, buttonNext: () => null } : {}),
      }}
      counter={{ container: { style: { top: 0, bottom: "unset" } } }}
      styles={{
        container: { backgroundColor: "var(--scrim)", backdropFilter: "blur(2px)" },
        slide: {
          paddingTop: "calc(3.75rem + env(safe-area-inset-top))",
        },
      }}
      labels={{
        Previous: t("transcript.galleryPrev"),
        Next: t("transcript.galleryNext"),
        "Zoom in": t("transcript.galleryZoomIn"),
        "Zoom out": t("transcript.galleryZoomOut"),
        Lightbox: t("transcript.gallery"),
        "Photo gallery": t("transcript.gallery"),
        "{index} of {total}": t("transcript.galleryAt", { index: "{index}", total: "{total}" }),
      }}
    />
  )
  return (
    <div
      className="contents"
      onPointerDownCapture={(e) => {
        from.current = { x: e.clientX, y: e.clientY }
        console.log("Q react down", e.pointerId, e.clientX, e.clientY)
      }}
      onPointerUpCapture={(e) => {
        const dx = e.clientX - from.current.x
        const dy = e.clientY - from.current.y
        const pullsDown = dy > 0 && dy > Math.abs(dx)
        dragged.current = Math.hypot(dx, dy) > 10 && !pullsDown
        console.log("Q react up", e.pointerId, e.clientX, e.clientY, "from", from.current.x, from.current.y, "dragged", dragged.current)
      }}
      onKeyDownCapture={() => {
        dragged.current = false
      }}
    >
      {lightbox}
    </div>
  )
}
