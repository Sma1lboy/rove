import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type MouseEvent, memo } from "react"
import { t } from "../i18n/index.ts"
import { Chip } from "../ui/controls/chip.tsx"
import {
  DIFF_FILE,
  DIFF_FILE_FOLD,
  DIFF_FILE_OTHERS,
  DIFF_FILE_TOOL,
  DIFF_GAP,
  diffRowClass,
} from "../ui/review/diff-row.ts"
import type { DiffGap } from "./diff-tidy.ts"

export const DiffFileRow = memo(function DiffFileRow(props: {
  index: number
  name: string
  path: string | null
  change: "added" | "deleted" | undefined
  closed: boolean
  viewed: boolean
  changedAgain: boolean
  cursor: boolean
  added: number
  removed: number
  others: number
  onToggleFold: (index: number, path: string | null) => void
  onToggleViewed: (path: string) => void
  onOthers: (e: MouseEvent, path: string) => void
}) {
  const { path } = props
  return (
    <div className={DIFF_FILE} data-cursor={props.cursor || undefined}>
      <Button
        variant="row"
        data-row={props.index}
        aria-expanded={!props.closed}
        aria-label={t(props.closed ? "review.unfold" : "review.fold", { path: props.name })}
        className={DIFF_FILE_FOLD}
        onClick={() => props.onToggleFold(props.index, path)}
      >
        <Chevron right={props.closed} className="text-subtle-foreground" />
        <span className="flex min-w-0 items-baseline gap-2">
          <span className={`min-w-0 truncate font-semibold ${props.viewed ? "text-muted-foreground" : ""}`}>
            {props.name}
          </span>
          {props.added ? <Chip tone="added">+{props.added}</Chip> : null}
          {props.removed ? <Chip tone="removed">−{props.removed}</Chip> : null}
          {props.change && <Chip tone="muted">{t(`files.state.${props.change}`)}</Chip>}
          {props.changedAgain ? (
            <span className="motion-safe:animate-fade-in" title={t("review.changedAgainHint")}>
              <Chip tone="warning">{t("review.changedAgain")}</Chip>
            </span>
          ) : null}
        </span>
      </Button>
      {path !== null && props.others > 0 && (
        <span className={DIFF_FILE_OTHERS}>
          <span className="flex min-h-0 min-w-0 overflow-hidden">
            <Button
              variant="row"
              aria-haspopup="menu"
              className={`${DIFF_FILE_TOOL} min-w-0 @max-md/preview:pl-6.5`}
              onClick={(e) => props.onOthers(e, path)}
            >
              <Icon name="users-group" />
              <span className="truncate">{t("overlap.also", { count: props.others })}</span>
              <Mark is="down" />
            </Button>
          </span>
        </span>
      )}
      {path !== null && (
        <Button
          variant="row"
          className={`${DIFF_FILE_TOOL} ml-auto flex-none`}
          aria-pressed={props.viewed}
          aria-label={t(props.viewed ? "review.unmarkViewed" : "review.markViewed", { path: props.name })}
          onClick={() => props.onToggleViewed(path)}
        >
          <Icon name={props.viewed ? "square-check" : "square"} />
          {t("review.viewed")}
        </Button>
      )}
    </div>
  )
})

export function DiffGapRow(props: {
  index: number
  gap: DiffGap
  inside: string
  cursor: boolean
  onOpen: (() => void) | undefined
}) {
  const { gap, inside, onOpen } = props
  const says = t(gap.first ? "review.gapAbove" : "review.gap", { count: gap.lines })
  const look = `${diffRowClass("hunk", { cursor: props.cursor, noted: false })} ${DIFF_GAP}`
  const body = (
    <>
      <span className="col-span-2 grid place-items-center">
        <Icon name="more" />
      </span>
      <span />
      <span className="flex min-w-0 items-baseline gap-2 font-sans">
        <span className="flex-none">{says}</span>
        {inside && <code className="min-w-0 truncate font-mono">{inside}</code>}
      </span>
    </>
  )
  if (!onOpen)
    return (
      <div data-row={props.index} className={look}>
        {body}
      </div>
    )
  return (
    <Button
      variant="row"
      data-row={props.index}
      className={`${look} w-full cursor-pointer text-left hover:bg-accent hover:text-foreground`}
      onClick={onOpen}
    >
      {body}
    </Button>
  )
}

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
