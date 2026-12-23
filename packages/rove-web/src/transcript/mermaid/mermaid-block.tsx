import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { cn } from "@sma1lboy/rove-ui/cn.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import * as s from "../../ui/chat/transcript.ts"
import { Pending } from "../../ui/controls/stale.tsx"
import { openGalleryFrom } from "../transcript-image.tsx"
import { colorsNow, watchColors } from "./mermaid-colors.ts"
import { type Drawn, mermaidStore } from "./mermaid-draw.ts"
import type { Drawing } from "./mermaid-render.ts"

export const isMermaid = (lang: string): boolean => /^(?:mermaid|mmd)$/i.test(lang)

const store = mermaidStore(() => t("transcript.diagramSlow"))

export const titleOf = (source: string): string | null =>
  /^[ \t]*(?:accTitle[ \t]*:|title(?:[ \t]*:|[ \t])|pie(?:[ \t]+showData)?[ \t]+title)[ \t]*(["'\p{L}\p{N}].*)$/mu
    .exec(source)?.[1]
    ?.trim()
    .replace(/^(["'])(.*)\1$/, "$2") ?? null

function useDrawn(source: string, writing: boolean, keepOld = false) {
  const colors = useSyncExternalStore(watchColors, colorsNow, () => null)
  const [last, setLast] = useState<{ of: string; drawn: Drawn } | null>(null)
  const kept = colors && !writing ? store.kept(source, colors) : null
  const [atOnce] = useState(kept !== null)
  useEffect(() => {
    if (writing || !colors) return
    let live = true
    void store.draw(source, colors).then((drawn) => live && setLast({ of: source, drawn }))
    return () => {
      live = false
    }
  }, [source, colors, writing])
  const retry = () => {
    if (!colors) return
    setLast(null)
    void store.draw(source, colors).then((drawn) => setLast((now) => now ?? { of: source, drawn }))
  }
  const drawn = kept ?? (last && (keepOld || last.of === source) ? last.drawn : null)
  return { drawn: writing ? null : drawn, retry, rise: atOnce ? "" : s.MD_DIAGRAM_RISE }
}

function DiagramImage({ drawing, source, className }: { drawing: Drawing; source: string; className: string }) {
  return (
    <Button variant="row" className={s.MD_DIAGRAM_OPEN} title={t("transcript.diagramOpen")} onClick={openGalleryFrom}>
      <img
        src={drawing.src}
        width={drawing.width}
        height={drawing.height}
        alt={titleOf(source) ?? t("transcript.diagram")}
        data-gallery=""
        className={className}
      />
    </Button>
  )
}

function Failed({ failure, onRetry }: { failure: Extract<Drawn, { error: string }>; onRetry: () => void }) {
  return (
    <>
      {t("transcript.diagramFailed", { error: failure.error })}
      {failure.passing && (
        <Button variant="link" className="ml-1.5" onClick={onRetry}>
          {t("transcript.retry")}
        </Button>
      )}
    </>
  )
}

export function MermaidBlock({
  source,
  writing,
  found,
  plain,
  copy,
}: { source: string; writing: boolean; found: boolean; plain: ReactNode; copy: ReactNode }) {
  useLocale()
  const { drawn, retry, rise } = useDrawn(source, writing)
  const [asSource, setAsSource] = useState(false)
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
            <DiagramImage drawing={drawing} source={source} className={cn(s.MD_DIAGRAM, rise)} />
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
      {drawn && "error" in drawn && (
        <p className={s.MD_DIAGRAM_NOTE}>
          <Failed failure={drawn} onRetry={retry} />
        </p>
      )}
    </>
  )
}

export function MermaidFile({ source }: { source: string }) {
  useLocale()
  const { drawn, retry, rise } = useDrawn(source, false, true)
  if (!drawn) return <Pending rows={6} />
  if ("drawing" in drawn)
    return <DiagramImage drawing={drawn.drawing} source={source} className={cn(s.MD_DIAGRAM_FILE, rise)} />
  return (
    <>
      <ErrorLine className="mb-2">
        <Failed failure={drawn} onRetry={retry} />
      </ErrorLine>
      <pre className={s.MD_PRE}>{source}</pre>
    </>
  )
}
