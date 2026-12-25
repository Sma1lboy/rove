import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react"
import { cn } from "../cn"
import { Checkbox } from "../forms/checkbox"
import { Icon } from "../icon"
import { reducedMotion } from "../motion"
import { SKELETON } from "./skeleton"
import { TABLE_CELL, TABLE_HEAD_CELL, TABLE_ROW, Table } from "./table"

export interface Column<Row> {
  readonly id: string
  readonly header: string
  readonly cell: (row: Row) => ReactNode
  readonly sort?: (a: Row, b: Row) => number
  readonly end?: boolean
  readonly width?: string
  readonly className?: string
}

export interface Sort {
  readonly id: string
  readonly down: boolean
}

const SORT_BUTTON =
  "-mx-2 inline-flex h-6 cursor-pointer items-center gap-1 rounded-item px-2 font-medium transition-[color,background-color] duration-120 ease-out hover:bg-accent hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring motion-reduce:transition-none touch:h-9"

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
  dense,
  sticky,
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
  dense?: boolean
  sticky?: boolean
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
    <Table
      label={label}
      sticky={sticky}
      stack={stack}
      dense={dense}
      className={className}
      aria-busy={loading || undefined}
    >
      <thead>
        <tr>
          {picks && (
            <th scope="col" className={cn(TABLE_HEAD_CELL, "w-10 pr-0 text-left")}>
              <Checkbox
                bare
                label="Select every row"
                checked={count === 0 ? false : count === ids.length ? true : "mixed"}
                onChange={() => onSelect?.(new Set(count === ids.length ? [] : ids))}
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
                className={cn(TABLE_HEAD_CELL, column.end ? "text-right" : "text-left", column.className)}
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
                {picks && <td data-pick="" className={cn(TABLE_CELL, "w-10 pr-0")} />}
                {columns.map((column, i) => (
                  <td
                    key={column.id}
                    data-label={column.header}
                    data-lead={i === 0 ? "" : undefined}
                    className={cn(TABLE_CELL, column.className)}
                  >
                    <span
                      className={cn(
                        SKELETON,
                        "h-3 rounded-control w-narrow:max-w-28",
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
                    <td data-pick="" className={cn(TABLE_CELL, "w-10 pr-0")}>
                      <Checkbox
                        bare
                        label={selectLabel(row)}
                        checked={on}
                        onChange={() => {
                          const next = new Set(selected)
                          if (on) next.delete(id)
                          else next.add(id)
                          onSelect?.(next)
                        }}
                      />
                    </td>
                  )}
                  {columns.map((column, i) => (
                    <td
                      key={column.id}
                      data-label={column.header}
                      data-lead={i === 0 ? "" : undefined}
                      className={cn(TABLE_CELL, column.end && "text-right tabular-nums", column.className)}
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
