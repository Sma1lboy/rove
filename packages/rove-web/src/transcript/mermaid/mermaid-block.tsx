import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import * as s from "../../ui/chat/transcript.ts"
import { Pending } from "../../ui/controls/stale.tsx"
import { openGalleryFrom } from "../transcript-image.tsx"
import { colorsNow, watchColors } from "./mermaid-colors.ts"
import { type Drawn, mermaidStore } from "./mermaid-draw.ts"
import type { Drawing } from "./mermaid-render.ts"

export const isMermaid = (lang: string): boolean => /^(?:mermaid|mmd)$/i.test(lang)

const store = mermaidStore(() => t("transcript.diagramSlow"))

function useDrawn(source: string, writing: boolean): Drawn | null {
  const colors = useSyncExternalStore(watchColors, colorsNow, () => null)
  const [last, setLast] = useState<Drawn | null>(null)
  const kept = colors && !writing ? store.kept(source, colors) : null
  useEffect(() => {
    if (writing || !colors) return
    let live = true
    void store.draw(source, colors).then((drawn) => live && setLast(drawn))
    return () => {
      live = false
    }
  }, [source, colors, writing])
  return writing ? null : (kept ?? last)
}

function DiagramImage({ drawing, className }: { drawing: Drawing; className: string }) {
  return (
    <Button variant="row" className={s.MD_DIAGRAM_OPEN} title={t("transcript.diagramOpen")} onClick={openGalleryFrom}>
      <img
        src={drawing.src}
        width={drawing.width}
        height={drawing.height}
        alt={t("transcript.diagram")}
        data-gallery=""
        className={className}
      />
    </Button>
  )
}

const DiagramError = ({ error }: { error: string }) => (
  <p className={s.MD_DIAGRAM_NOTE}>{t("transcript.diagramFailed", { error })}</p>
)

export function MermaidBlock({
  source,
  writing,
  found,
  plain,
  copy,
}: { source: string; writing: boolean; found: boolean; plain: ReactNode; copy: ReactNode }) {
  useLocale()
  const drawn = useDrawn(source, writing)
  const sawSource = useRef(writing)
  const [asSource, setAsSource] = useState(false)
  if (!writing && !drawn && !sawSource.current) return <Pending rows={4} className="mb-2 last:mb-0" />
  const drawing = drawn && "drawing" in drawn ? drawn.drawing : null
  const showing = drawing && !asSource && !found
  const label = t(showing ? "transcript.diagramSource" : "transcript.diagramShow")
  return (
    <>
      <div
        className={s.MD_PRE_BOX}
        data-md-code={showing ? undefined : ""}
        data-md-diagram={showing ? "drawn" : drawn && !drawing ? "failed" : "source"}
      >
        {showing ? (
          <div className="min-w-0 flex-1">
            <DiagramImage drawing={drawing} className={s.MD_DIAGRAM} />
          </div>
        ) : (
          plain
        )}
        <div className={s.MD_DIAGRAM_TOOLS}>
          {drawing && !found && (
            <Button
              variant="icon"
              className={s.MD_PRE_COPY}
              aria-label={label}
              title={label}
              onClick={() => setAsSource(!asSource)}
            >
              <Icon name={showing ? "code" : "photo"} />
            </Button>
          )}
          {copy}
        </div>
      </div>
      {drawn && "error" in drawn && <DiagramError error={drawn.error} />}
    </>
  )
}

export function MermaidFile({ source }: { source: string }) {
  useLocale()
  const drawn = useDrawn(source, false)
  if (!drawn) return <Pending rows={6} />
  if ("drawing" in drawn) return <DiagramImage drawing={drawn.drawing} className={s.MD_DIAGRAM_FILE} />
  return (
    <>
      <ErrorLine className="mb-2">{t("transcript.diagramFailed", { error: drawn.error })}</ErrorLine>
      <pre className={s.MD_PRE}>{source}</pre>
    </>
  )
}
