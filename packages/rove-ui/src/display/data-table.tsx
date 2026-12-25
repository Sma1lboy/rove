import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react"
import { cn } from "../cn"
import { Mark } from "../glyph"
import { Icon } from "../icon"
import { reducedMotion } from "../motion"
import { tickBox } from "../task-box"
import { SKELETON } from "./skeleton"
import { TABLE_CELL, TABLE_HEAD_CELL, TABLE_ROW, Table } from "./table"

export interface Column<Row> {
  readonly id: string
  readonly header: string
  readonly cell: (row: Row) => ReactNode
  readonly sort?: (a: Row, b: Row) => number
  readonly end?: boolean
  readonly width?: string
}

export interface Sort {
  readonly id: string
  readonly down: boolean
}

const SORT_BUTTON =
  "-mx-1.5 inline-flex h-6 cursor-pointer items-center gap-1 rounded-item px-1.5 font-medium transition-[color,background-color] duration-120 ease-out hover:bg-accent hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring motion-reduce:transition-none touch:h-9"

function Tick({
  state,
  label,
  onToggle,
}: {
  state: "on" | "off" | "mixed"
  label: string
  onToggle: () => void
}) {
  return (
    <span className="relative grid w-fit flex-none touch:after:absolute touch:after:-inset-3 touch:after:content-['']">
      <input
        type="checkbox"
        aria-label={label}
        className="peer absolute inset-0 z-1 m-0 size-full cursor-pointer opacity-0 touch:-inset-3 touch:size-[calc(100%_+_1.5rem)]"
        checked={state === "on"}
        ref={(el) => {
          if (el) el.indeterminate = state === "mixed"
        }}
        onChange={onToggle}
      />
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none peer-focus-visible:outline-1 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring",
          tickBox(state !== "off"),
        )}
      >
        <Mark is={state === "mixed" ? "minus" : "check"} />
      </span>
    </span>
  )
}

export function DataTable<Row>({
  label,
  columns,
  rows,
  rowId,
  selected,
  onSelect,
  selectLabel = (row) => `Select ${rowId(row)}`,
  sort: sortProp,
  onSort,
  loading,
  empty,
  stack = true,
  className,
}: {
  label: string
  columns: readonly Column<Row>[]
  rows: readonly Row[]
  rowId: (row: Row) => string
  selected?: ReadonlySet<string>
  onSelect?: (next: Set<string>) => void
  selectLabel?: (row: Row) => string
  sort?: Sort | null
  onSort?: (next: Sort | null) => void
  loading?: boolean
  empty?: ReactNode
  stack?: boolean
  className?: string
}) {
  const [own, setOwn] = useState<Sort | null>(null)
  const sort = sortProp === undefined ? own : sortProp
  const setSort = onSort ?? setOwn
  const body = useRef<HTMLTableSectionElement>(null)
  const tops = useRef(new Map<string, number>())
  const ordered = useMemo(() => {
    const by = sort && columns.find((column) => column.id === sort.id)?.sort
    if (!by || !sort) return rows
    return [...rows].sort((a, b) => (sort.down ? by(b, a) : by(a, b)))
  }, [rows, columns, sort])
  useLayoutEffect(() => {
    const next = new Map<string, number>()
    const still = reducedMotion()
    for (const row of body.current?.querySelectorAll<HTMLElement>("tr[data-row]") ?? []) {
      const id = row.dataset.row ?? ""
      const was = tops.current.get(id)
      next.set(id, row.offsetTop)
      if (!still && was !== undefined && was !== row.offsetTop)
        row.animate([{ translate: `0 ${was - row.offsetTop}px` }, { translate: "0 0" }], {
          duration: 240,
          easing: "cubic-bezier(0.2, 0, 0, 1)",
        })
    }
    tops.current = next
  })
  const picks = selected && onSelect
  const ids = rows.map(rowId)
  const count = ids.filter((id) => selected?.has(id)).length
  const span = columns.length + (picks ? 1 : 0)
  return (
    <Table label={label} sticky stack={stack} className={className} aria-busy={loading || undefined}>
      <thead>
        <tr>
          {picks && (
            <th scope="col" className={cn(TABLE_HEAD_CELL, "w-10 pr-0")}>
              <Tick
                label="Select every row"
                state={count === 0 ? "off" : count === ids.length ? "on" : "mixed"}
                onToggle={() => onSelect?.(new Set(count === ids.length ? [] : ids))}
              />
            </th>
          )}
          {columns.map((column) => {
            const on = sort?.id === column.id
            return (
              <th
                key={column.id}
                scope="col"
                aria-sort={column.sort ? (on ? (sort?.down ? "descending" : "ascending") : "none") : undefined}
                style={{ width: column.width }}
                className={cn(TABLE_HEAD_CELL, column.end && "text-right")}
              >
                {column.sort ? (
                  <button
                    type="button"
                    className={cn(SORT_BUTTON, "group/sort", column.end && "flex-row-reverse", on && "text-foreground")}
                    onClick={() =>
                      setSort(!on ? { id: column.id, down: false } : sort?.down ? null : { id: column.id, down: true })
                    }
                  >
                    {column.header}
                    <Icon
                      name="arrow-up"
                      size="xs"
                      className={cn(
                        "transition-[rotate,opacity] duration-180 ease-snap motion-reduce:transition-none",
                        on
                          ? "opacity-100"
                          : "opacity-0 group-hover/sort:opacity-50 group-focus-visible/sort:opacity-50",
                        on && sort?.down && "rotate-180",
                      )}
                    />
                  </button>
                ) : (
                  column.header
                )}
              </th>
            )
          })}
        </tr>
      </thead>
      <tbody ref={body}>
        {loading
          ? [0, 1, 2].map((line) => (
              <tr key={line} className={TABLE_ROW}>
                {picks && <td className={cn(TABLE_CELL, "w-10 pr-0")} />}
                {columns.map((column, i) => (
                  <td key={column.id} data-label={column.header} className={TABLE_CELL}>
                    <span
                      className={cn(
                        SKELETON,
                        "inline-block h-3 rounded-control align-middle",
                        i === 0 ? "w-3/4" : "w-1/2",
                        column.end && "ml-auto",
                      )}
                    />
                  </td>
                ))}
              </tr>
            ))
          : ordered.map((row) => {
              const id = rowId(row)
              const on = Boolean(selected?.has(id))
              return (
                <tr key={id} data-row={id} aria-selected={picks ? on : undefined} className={TABLE_ROW}>
                  {picks && (
                    <td className={cn(TABLE_CELL, "w-10 pr-0")}>
                      <Tick
                        label={selectLabel(row)}
                        state={on ? "on" : "off"}
                        onToggle={() => {
                          const next = new Set(selected)
                          if (on) next.delete(id)
                          else next.add(id)
                          onSelect?.(next)
                        }}
                      />
                    </td>
                  )}
                  {columns.map((column) => (
                    <td
                      key={column.id}
                      data-label={column.header}
                      className={cn(TABLE_CELL, column.end && "text-right tabular-nums")}
                    >
                      {column.cell(row)}
                    </td>
                  ))}
                </tr>
              )
            })}
        {!loading && rows.length === 0 && (
          <tr>
            <td colSpan={span} className="p-0">
              {empty}
            </td>
          </tr>
        )}
      </tbody>
    </Table>
  )
}
