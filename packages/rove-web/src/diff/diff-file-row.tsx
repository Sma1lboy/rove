import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { memo } from "react"
import { t } from "../i18n/index.ts"
import { Chip } from "../ui/controls/chip.tsx"
import { DIFF_FILE_NAME, diffRowClass } from "../ui/review/diff-row.ts"

export const DiffFileRow = memo(function DiffFileRow(props: {
  index: number
  name: string
  path: string | null
  closed: boolean
  viewed: boolean
  changedAgain: boolean
  cursor: boolean
  added: number
  removed: number
  onToggleFold: (index: number, path: string | null) => void
  onToggleViewed: (path: string) => void
}) {
  return (
    <div className="sticky -top-1.5 z-2 flex items-center bg-background">
      <Button
        variant="row"
        data-row={props.index}
        aria-expanded={!props.closed}
        aria-label={t(props.closed ? "review.unfold" : "review.fold", { path: props.name })}
        className={`${diffRowClass("file", { cursor: props.cursor, noted: false })} min-w-0 flex-1 text-left ${props.viewed ? "opacity-60" : ""}`}
        onClick={() => props.onToggleFold(props.index, props.path)}
      >
        <span className="grid place-items-center text-subtle">
          <Chevron right={props.closed} />
        </span>
        <span className={DIFF_FILE_NAME}>
          <span className="min-w-0 truncate">{props.name}</span>
          {props.added ? <Chip tone="added">+{props.added}</Chip> : null}
          {props.removed ? <Chip tone="removed">−{props.removed}</Chip> : null}
          {props.changedAgain ? (
            <span className="motion-safe:animate-fade-in" title={t("review.changedAgainHint")}>
              <Chip tone="warning">{t("review.changedAgain")}</Chip>
            </span>
          ) : null}
        </span>
      </Button>
      {props.path !== null && (
        <Button
          variant="link"
          hit="tight"
          className="mt-2 flex-none px-2"
          aria-pressed={props.viewed}
          aria-label={t(props.viewed ? "review.unmarkViewed" : "review.markViewed", { path: props.name })}
          onClick={() => props.path !== null && props.onToggleViewed(props.path)}
        >
          {props.viewed ? t("review.viewedOn") : t("review.viewed")}
        </Button>
      )}
    </div>
  )
})

export function DiffStubRow(props: { index: number; text: string; cursor: boolean; onOpen: (() => void) | undefined }) {
  return (
    <div data-row={props.index} className={diffRowClass("meta", { cursor: props.cursor, noted: false })}>
      <span className="col-span-3" />
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 font-sans whitespace-normal">
        {props.text}
        {props.onOpen && (
          <Button variant="link" hit="tight" onClick={props.onOpen}>
            {t("preview.openFile")}
          </Button>
        )}
      </span>
    </div>
  )
}
