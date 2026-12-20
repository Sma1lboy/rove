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

export function ImageGallery({ slides, index }: { slides: readonly GallerySlide[]; index: number }) {
  return (
    <Lightbox
      open
      close={closeDialog}
      slides={slides.map((slide) => ({ src: slide.src, alt: slide.alt }))}
      index={index}
      plugins={slides.length > 1 ? [Counter, Zoom] : [Zoom]}
      carousel={{ finite: true, preload: 1 }}
      controller={{ closeOnBackdropClick: true, closeOnPullDown: true }}
      zoom={{ scrollToZoom: true, maxZoomPixelRatio: 4 }}
      render={slides.length < 2 ? { buttonPrev: () => null, buttonNext: () => null } : undefined}
      counter={{ container: { style: { top: 0, bottom: "unset" } } }}
      styles={{ container: { backgroundColor: "var(--scrim)", backdropFilter: "blur(2px)" } }}
      labels={{
        Previous: t("transcript.galleryPrev"),
        Next: t("transcript.galleryNext"),
        Close: t("transcript.galleryClose"),
        "Zoom in": t("transcript.galleryZoomIn"),
        "Zoom out": t("transcript.galleryZoomOut"),
        Lightbox: t("transcript.gallery"),
        "Photo gallery": t("transcript.gallery"),
        "{index} of {total}": t("transcript.galleryAt", { index: "{index}", total: "{total}" }),
      }}
    />
  )
}
