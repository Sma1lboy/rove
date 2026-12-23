import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type KeyboardEvent, useEffect, useRef } from "react"
import { t } from "../../i18n/index.ts"
import { useKeptScroll } from "../../lib/kept/scroll-hold.ts"
import { readArtifactScroll, writeArtifactScroll } from "../artifact-scroll.ts"
import { Marked } from "./marked.tsx"
import { useRowWindow } from "./row-window.ts"
import { type Columns, columnSpan, textPx } from "./table-columns.ts"
import type { TableAsk } from "./table-order.ts"
import { type Table, cellText } from "./table-parse.ts"

const CELL_CHARS = 200
const COLUMNS_AHEAD_PX = 200

export interface Cell {
  readonly at: number
  readonly column: number
}

export function TableGrid(props: {
  table: Table
  columns: Columns
  rows: number
  rowAt: (at: number) => number
  first: number
  query: string
  sort: TableAsk["sort"]
  rowHeight: number
  viewKey: string
  picked: Cell | null
  onPick: (cell: Cell | null) => void
  onColumn: (column: number, target: HTMLElement) => void
}) {
  const { table, columns, rows, rowAt, first, query, sort, rowHeight, picked, onPick } = props
  const { names, lefts, numeric, charPx } = columns
  const scroller = useRef<HTMLDivElement>(null)
  const win = useRowWindow(scroller, rows, rowHeight, rowHeight)
  const keep = useKeptScroll(scroller, props.viewKey, true, readArtifactScroll, writeArtifactScroll)
  const numberWidth = 20 + Math.ceil(String(table.rows).length * charPx)
  const [from, to] = columnSpan(lefts, win.left - COLUMNS_AHEAD_PX, win.left + win.width + COLUMNS_AHEAD_PX)
  const shownColumns = Array.from({ length: to - from }, (_, i) => from + i)
  const width = numberWidth + columns.total
  const widthOf = (column: number) => (lefts[column + 1] as number) - (lefts[column] as number)

  const { reveal } = win
  useEffect(() => {
    const el = scroller.current
    if (!picked || !el) return
    reveal(picked.at)
    const left = lefts[picked.column] as number
    const right = lefts[picked.column + 1] as number
    const view = el.clientWidth - numberWidth
    if (left < el.scrollLeft) el.scrollLeft = left
    else if (right > el.scrollLeft + view) el.scrollLeft = Math.min(left, right - view)
  }, [picked, reveal, lefts, numberWidth])

  const move = (e: KeyboardEvent) => {
    if (e.key === "Escape" && picked) onPick(null)
    else {
      const step = STEPS[e.key]
      if (!step || rows === 0) return
      const at = picked ? Math.max(0, Math.min(rows - 1, picked.at + step[0])) : win.from
      const column = picked ? Math.max(0, Math.min(table.columns - 1, picked.column + step[1])) : from
      onPick({ at, column })
    }
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <div
      ref={scroller}
      {...ARIA.grid}
      aria-rowcount={rows + 1}
      aria-colcount={table.columns}
      aria-label={t("dataView.table")}
      data-align-skip="cells of a data table"
      className="min-h-0 flex-1 overflow-auto border-t-hairline border-border font-mono text-meta outline-none focus-visible:border-ring"
      onKeyDown={move}
      onScroll={(e) => {
        win.scrolled()
        keep(e)
      }}
    >
      <div className="relative" style={{ width, height: win.height + rowHeight }}>
        <div
          {...ARIA.row}
          aria-rowindex={1}
          className="sticky top-0 z-2 flex bg-secondary"
          style={{ height: rowHeight }}
        >
          <span
            className="sticky left-0 z-1 flex-none border-r-hairline border-b-hairline border-border bg-secondary"
            style={{ width: numberWidth }}
          />
          <span className="flex-none" style={{ width: lefts[from] }} />
          {shownColumns.map((column) => {
            const sorted = sort?.column === column ? (sort.down ? "descending" : "ascending") : undefined
            return (
              <Button
                variant="row"
                key={column}
                {...ARIA.head}
                aria-sort={sorted}
                aria-colindex={column + 1}
                aria-haspopup="menu"
                title={textPx(names[column] as string, charPx) > widthOf(column) ? names[column] : undefined}
                className={`flex flex-none items-center gap-1 border-r-hairline border-b-hairline border-border px-2 text-left hover:bg-accent focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ring data-menu-open:bg-accent ${sorted ? "text-primary" : "text-foreground"} ${numeric[column] ? "justify-end" : ""}`}
                style={{ width: widthOf(column) }}
                onClick={(e) => props.onColumn(column, e.currentTarget)}
              >
                <span className="min-w-0 truncate font-medium">{names[column]}</span>
                {sorted && (
                  <Icon
                    key={sorted}
                    name={sort?.down ? "arrow-down" : "arrow-up"}
                    size="xs"
                    className="flex-none motion-safe:animate-pop"
                  />
                )}
              </Button>
            )
          })}
        </div>
        <div className="absolute left-0" style={{ top: win.top + rowHeight, width }}>
          {Array.from({ length: Math.max(0, Math.min(win.to, rows) - win.from) }, (_, i) => {
            const at = win.from + i
            const row = rowAt(at)
            return (
              <div
                key={at}
                {...ARIA.row}
                aria-rowindex={at + 2}
                className="group/row flex hover:bg-accent"
                style={{ height: rowHeight }}
              >
                <span
                  className="sticky left-0 z-1 flex flex-none items-center justify-end border-r-hairline border-b-hairline border-border/60 bg-background px-2 text-subtle-foreground tabular-nums select-none"
                  style={{ width: numberWidth }}
                >
                  {row - first + 1}
                </span>
                <span className="flex-none" style={{ width: lefts[from] }} />
                {shownColumns.map((column) => {
                  const on = picked?.at === at && picked.column === column
                  const text = cellText(table, row, column)
                  return (
                    <span
                      key={column}
                      {...ARIA.cell}
                      aria-colindex={column + 1}
                      aria-selected={on}
                      className={`flex flex-none cursor-default items-center border-r-hairline border-b-hairline border-border/60 px-2 ${numeric[column] ? "justify-end tabular-nums" : ""} ${on ? "bg-primary-soft" : ""}`}
                      style={{ width: widthOf(column) }}
                      onClick={() => {
                        scroller.current?.focus({ preventScroll: true })
                        onPick(on ? null : { at, column })
                      }}
                    >
                      <span className="min-w-0 truncate whitespace-pre">
                        <Marked text={text.slice(0, CELL_CHARS).replace(/[\r\n]+/g, " ↵ ")} query={query} />
                      </span>
                    </span>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
      {rows === 0 && (
        <p className="sticky left-0 m-0 w-fit px-3 py-3 font-sans text-meta text-subtle-foreground">
          {t(query.trim() === "" ? "dataView.noRows" : "dataView.noHits")}
        </p>
      )}
    </div>
  )
}

const ARIA = {
  grid: { role: "grid", tabIndex: 0 },
  row: { role: "row" },
  head: { role: "columnheader" },
  cell: { role: "gridcell", tabIndex: -1 },
} as const

const STEPS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  PageUp: [-20, 0],
  PageDown: [20, 0],
  Home: [Number.NEGATIVE_INFINITY, 0],
  End: [Number.POSITIVE_INFINITY, 0],
}
