import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { type MouseEvent, type ReactNode, memo, useMemo, useRef, useState } from "react"
import { type FileJump, jumpRanges } from "../browser/file-jump.ts"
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
import { matchRanges, paint, shifted, wordRanges } from "./diff-paint.ts"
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
const DRAWN_BEFORE_HIT = 500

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
  jump?: FileJump
  lines?: boolean
  composer?: ReactNode
  onClick: (index: number, e: MouseEvent) => void
  onEditNote: (note: Note) => void
}) {
  const { index, row, noted } = props
  const [full, setFull] = useState(false)
  const jumped = useMemo(() => (props.jump ? jumpRanges(props.jump, row.text) : []), [props.jump, row.text])
  const hit = jumped[0]
  const from = full || !hit || hit.to <= MAX_DRAWN ? 0 : Math.max(0, hit.from - DRAWN_BEFORE_HIT)
  const text = full ? row.text : row.text.slice(from, from + MAX_DRAWN)
  const after = row.text.length - from - text.length
  const words = useMemo(
    () => (props.partner === undefined ? undefined : wordRanges(row.text, props.partner)),
    [row.text, props.partner],
  )
  const pieces = paint(text, shifted(from, props.syntax), shifted(from, words), [
    ...(props.query ? matchRanges(text, props.query) : []),
    ...shifted(from, jumped),
  ])
  const more = (count: number, side: string) =>
    count > 0 && (
      <Button
        variant="link"
        hit="tight"
        className={`${side} select-none text-subtle`}
        onClick={(e) => {
          e.stopPropagation()
          setFull(true)
        }}
      >
        {t("review.lineClipped", { count: count.toLocaleString() })}
      </Button>
    )
  return (
    <div>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the view's keys (j/k) move the cursor */}
      <div
        data-row={index}
        className={`${diffRowClass(row.kind, { cursor: props.cursor, noted })} scroll-mt-9`}
        onClick={(e) => props.onClick(index, e)}
      >
        <span className={OLD_GUTTER}>{row.oldNo ?? ""}</span>
        <span className={DIFF_GUTTER}>{row.newNo ?? ""}</span>
        <span className={diffSignClass(row.kind, noted, props.changed)}>
          {row.kind === "add" ? "+" : row.kind === "del" ? "−" : noted ? "●" : props.changed ? "▎" : " "}
        </span>
        <span
          className={diffCodeClass(row.kind, props.syntax !== undefined)}
          data-lines={props.lines ? (row.newNo ?? undefined) : undefined}
        >
          {more(from, "mr-2")}
          {pieces.map((p) =>
            p.kind || p.word || p.match ? (
              <span
                key={p.at}
                data-jump={hit && p.at + from === hit.from ? "" : undefined}
                className={`${p.kind ? SYNTAX_INK[p.kind] : ""} ${p.word ? (WORD_BG[row.kind] ?? "") : ""} ${p.match ? SEARCH_MARK : ""}`}
              >
                {p.text}
              </span>
            ) : (
              p.text
            ),
          )}
          {more(after, "ml-2")}
        </span>
        {props.actions}
      </div>
      {props.notes?.map((note) => (
        <DiffNoteLine key={note.id} note={note} onEdit={() => props.onEditNote(note)} />
      ))}
      {props.composer}
    </div>
  )
})
