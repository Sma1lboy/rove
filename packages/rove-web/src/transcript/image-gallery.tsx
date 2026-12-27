import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { useRef } from "react"
import Lightbox from "yet-another-react-lightbox"
import Counter from "yet-another-react-lightbox/plugins/counter"
import Zoom from "yet-another-react-lightbox/plugins/zoom"
import "yet-another-react-lightbox/plugins/counter.css"
import "yet-another-react-lightbox/styles.css"
import { t } from "../i18n/index.ts"
import { closeDialog } from "../ui.ts"

export interface GallerySlide {
  readonly src: string
  readonly alt: string
}

const BUTTON = String.raw`[&_.yarl\_\_button]:grid! [&_.yarl\_\_button]:size-9! [&_.yarl\_\_button]:touch:size-11! [&_.yarl\_\_button]:flex-none! [&_.yarl\_\_button]:place-items-center! [&_.yarl\_\_button]:rounded-icon! [&_.yarl\_\_button]:border-none! [&_.yarl\_\_button]:bg-transparent! [&_.yarl\_\_button]:shadow-none! [&_.yarl\_\_button]:p-0! [&_.yarl\_\_button]:text-foreground! [&_.yarl\_\_button]:filter-none! [@media(hover:hover)]:[&_.yarl\_\_button:hover:not(:disabled)]:bg-accent! [&_.yarl\_\_button svg]:[filter:drop-shadow(0_0_2px_var(--background))_drop-shadow(0_0_2px_var(--background))]! [&_.yarl\_\_button:disabled]:cursor-default! [&_.yarl\_\_button:disabled]:opacity-35! [&_.yarl\_\_button:focus-visible]:outline! [&_.yarl\_\_button:focus-visible]:outline-1! [&_.yarl\_\_button:focus-visible]:outline-offset-2! [&_.yarl\_\_button:focus-visible]:outline-ring!`
const TOOLBAR = String.raw`[&_.yarl\_\_toolbar]:gap-2! [&_.yarl\_\_toolbar]:pt-[max(0.75rem,env(safe-area-inset-top))]! [&_.yarl\_\_toolbar]:pr-[max(0.75rem,env(safe-area-inset-right))]!`
const COUNTER = String.raw`[&_.yarl\_\_counter]:pt-[max(0.75rem,env(safe-area-inset-top))]! [&_.yarl\_\_counter]:pl-[max(1rem,env(safe-area-inset-left))]! [&_.yarl\_\_counter]:font-sans! [&_.yarl\_\_counter]:text-body! [&_.yarl\_\_counter]:leading-9! [&_.yarl\_\_counter]:touch:leading-11! [&_.yarl\_\_counter]:text-foreground! [&_.yarl\_\_counter]:tabular-nums! [&_.yarl\_\_counter]:[text-shadow:0_0_4px_var(--background),0_0_4px_var(--background)]!`
const ARROWS = String.raw`[&_.yarl\_\_navigation\_prev]:left-[max(0.75rem,env(safe-area-inset-left))]! [&_.yarl\_\_navigation\_next]:right-[max(0.75rem,env(safe-area-inset-right))]! [&_.yarl\_\_navigation\_prev]:max-[560px]:left-[calc(50%-3.25rem)]! [&_.yarl\_\_navigation\_next]:max-[560px]:right-[calc(50%-3.25rem)]! [&_.yarl\_\_navigation\_prev]:max-[560px]:top-auto! [&_.yarl\_\_navigation\_next]:max-[560px]:top-auto! [&_.yarl\_\_navigation\_prev]:max-[560px]:bottom-[calc(4.5rem+env(safe-area-inset-bottom))]! [&_.yarl\_\_navigation\_next]:max-[560px]:bottom-[calc(4.5rem+env(safe-area-inset-bottom))]! [&_.yarl\_\_navigation\_prev]:max-[560px]:transform-none! [&_.yarl\_\_navigation\_next]:max-[560px]:transform-none!`

const ROOM = String.raw`[&_.yarl\_\_slide]:pb-[calc(3.75rem+env(safe-area-inset-bottom))]! [&_.yarl\_\_slide]:max-[560px]:pb-[calc(8rem+env(safe-area-inset-bottom))]!`

const icon = (name: IconName) => () => <Icon name={name} size="md" />

export function ImageGallery({ slides, index }: { slides: readonly GallerySlide[]; index: number }) {
  const from = useRef({ x: 0, y: 0 })
  const dragged = useRef(false)
  const lightbox = (
    <Lightbox
      open
      close={() => {
        if (!dragged.current) closeDialog()
        dragged.current = false
      }}
      slides={slides.map((slide) => ({ src: slide.src, alt: slide.alt }))}
      index={index}
      className={`${BUTTON} ${TOOLBAR} ${COUNTER} ${ARROWS} ${ROOM}`}
      plugins={slides.length > 1 ? [Counter, Zoom] : [Zoom]}
      carousel={{ finite: true, preload: 1 }}
      controller={{ closeOnBackdropClick: true, closeOnPullDown: true }}
      zoom={{ scrollToZoom: true, maxZoomPixelRatio: 4 }}
      render={{
        buttonClose: () => (
          <button
            key="close"
            type="button"
            className="yarl__button"
            data-nav="close"
            aria-label={t("transcript.galleryClose")}
            title={t("transcript.galleryClose")}
            onClick={closeDialog}
          >
            <Icon name="close" size="md" />
          </button>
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
      }}
      onPointerUpCapture={(e) => {
        const dx = e.clientX - from.current.x
        const dy = e.clientY - from.current.y
        const pullsDown = dy > 0 && dy > Math.abs(dx)
        dragged.current = Math.hypot(dx, dy) > 10 && !pullsDown
      }}
      onKeyDownCapture={() => {
        dragged.current = false
      }}
    >
      {lightbox}
    </div>
  )
}
