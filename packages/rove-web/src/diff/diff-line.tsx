import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Fragment, type MouseEvent, type ReactNode, memo, useEffect, useMemo, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import type { Note } from "../review/review-notes.ts"
import {
  DIFF_GUTTER,
  OLD_GUTTER,
  SYNTAX_INK,
  WORD_BG,
  diffCodeClass,
  diffRowClass,
  diffSignClass,
} from "../ui/review/diff-row.ts"
import { SEARCH_MARK } from "../ui/shell/search.ts"
import { matchRanges, paint, wordRanges } from "./diff-paint.ts"
import { DiffNoteLine } from "./diff-row-actions.tsx"
import type { Span } from "./diff-syntax.ts"
import type { DiffRow } from "./diff.ts"

export interface RowHandlers {
  rowClick: (index: number, e: MouseEvent) => void
  fileClick: (index: number, path: string | null) => void
  viewedClick: (path: string) => void
  editNote: (note: Note) => void
}

export function useRowHandlers(handlers: RowHandlers): RowHandlers {
  const latest = useRef(handlers)
  latest.current = handlers
  return useMemo(
    () => ({
      rowClick: (i, e) => latest.current.rowClick(i, e),
      fileClick: (i, path) => latest.current.fileClick(i, path),
      viewedClick: (path) => latest.current.viewedClick(path),
      editNote: (note) => latest.current.editNote(note),
    }),
    [],
  )
}

const MAX_DRAWN = 2000
const DRAW_STEP = 400

export function useDrawLimit(total: number, reach: number) {
  const [limit, setLimit] = useState(DRAW_STEP)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const at = end.current
    if (!at || limit >= total) return
    const seen = new IntersectionObserver(
      (hits) => hits.some((h) => h.isIntersecting) && setLimit((n) => n + DRAW_STEP),
      {
        root: at.parentElement,
        rootMargin: "1200px 0px",
      },
    )
    seen.observe(at)
    return () => seen.disconnect()
  }, [limit, total])
  return { count: drawCount(limit, total, reach), end }
}

export const drawCount = (limit: number, total: number, reach: number): number =>
  Math.min(total, Math.max(limit, reach + DRAW_STEP / 4))

export const DiffLine = memo(function DiffLine(props: {
  index: number
  row: DiffRow
  cursor: boolean
  noted: boolean
  actions: ReactNode
  notes: readonly Note[] | undefined
  changed: boolean
  syntax: readonly Span[] | undefined
  partner: string | undefined
  query: string | undefined
  composer?: ReactNode
  editId?: string
  onClick: (index: number, e: MouseEvent) => void
  onEditNote: (note: Note) => void
}) {
  const { index, row, noted } = props
  const [full, setFull] = useState(false)
  const clipped = !full && row.text.length > MAX_DRAWN
  const text = clipped ? row.text.slice(0, MAX_DRAWN) : row.text
  const words = useMemo(
    () => (props.partner === undefined ? undefined : wordRanges(row.text, props.partner)),
    [row.text, props.partner],
  )
  const pieces = paint(text, props.syntax, words, props.query ? matchRanges(text, props.query) : undefined)
  return (
    <div>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the view's keys (j/k) move the cursor */}
      <div
        data-row={index}
        className={diffRowClass(row.kind, { cursor: props.cursor, noted })}
        onClick={(e) => props.onClick(index, e)}
      >
        <span className={OLD_GUTTER}>{row.oldNo ?? ""}</span>
        <span className={DIFF_GUTTER}>{row.newNo ?? ""}</span>
        <span className={diffSignClass(row.kind, noted, props.changed)}>
          {row.kind === "add" ? "+" : row.kind === "del" ? "−" : noted ? "●" : props.changed ? "▎" : " "}
        </span>
        <span className={diffCodeClass(row.kind, props.syntax !== undefined)}>
          {pieces.map((p) =>
            p.kind || p.word || p.match ? (
              <span
                key={p.at}
                className={`${p.kind ? SYNTAX_INK[p.kind] : ""} ${p.word ? (WORD_BG[row.kind] ?? "") : ""} ${p.match ? SEARCH_MARK : ""}`}
              >
                {p.text}
              </span>
            ) : (
              p.text
            ),
          )}
          {clipped && (
            <Button
              variant="link"
              hit="tight"
              className="ml-2 text-subtle"
              onClick={(e) => {
                e.stopPropagation()
                setFull(true)
              }}
            >
              {t("review.lineClipped", { count: (row.text.length - MAX_DRAWN).toLocaleString() })}
            </Button>
          )}
        </span>
        {props.actions}
      </div>
      {props.notes?.map((note) =>
        note.id === props.editId ? (
          <Fragment key={note.id}>{props.composer}</Fragment>
        ) : (
          <DiffNoteLine key={note.id} note={note} onEdit={() => props.onEditNote(note)} />
        ),
      )}
      {props.editId === undefined && props.composer}
    </div>
  )
})
