import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { TOOLBAR_HEIGHT } from "@sma1lboy/rove-ui/recipes.ts"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useMemo, useState } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import { useNarrow } from "../../shell/layout.ts"
import { type MenuItem, menu } from "../../ui.ts"
import { Pending } from "../../ui/controls/stale.tsx"
import { PLACEHOLDER_LINE } from "../../ui/controls/text.ts"
import { ToolbarSearch } from "../../ui/controls/toolbar-search.tsx"
import { ARTIFACT_NOTE } from "../../ui/shell/panel.ts"
import type { DataProps } from "./data-view.tsx"
import { useDataWork, useWorked } from "./data-work.ts"
import { ENCODINGS, type Encoding } from "./decode.ts"
import { tableColumns } from "./table-columns.ts"
import { TableFilters } from "./table-filters.tsx"
import { type Cell, TableGrid } from "./table-grid.tsx"
import { type TableAsk, type TableFilter, filterOn } from "./table-order.ts"
import { DELIMITERS, type Delimiter, cellText } from "./table-parse.ts"
import { ValueStrip } from "./value-strip.tsx"
import type { OpenTable } from "./work.ts"

interface Settings {
  readonly query: string
  readonly filters: readonly TableFilter[]
  readonly sort: TableAsk["sort"]
  readonly header: boolean
  readonly delimiter: Delimiter | "auto"
  readonly encoding: Encoding | "auto"
}

const PLAIN: Settings = { query: "", filters: [], sort: null, header: true, delimiter: "auto", encoding: "auto" }
const MAX_KEPT = 50
const keptSettings = new Map<string, Settings>()

function useSettings(key: string): readonly [Settings, (over: Partial<Settings>) => void] {
  const [settings, set] = useState(() => keptSettings.get(key) ?? PLAIN)
  const put = (over: Partial<Settings>) =>
    set((was) => {
      const next = { ...was, ...over }
      keptSettings.delete(key)
      keptSettings.set(key, next)
      const oldest = keptSettings.keys().next().value
      if (keptSettings.size > MAX_KEPT && oldest !== undefined) keptSettings.delete(oldest)
      return next
    })
  return [settings, put]
}

function cellCharPx(): number {
  const probe = document.createElement("span")
  probe.className = "invisible absolute font-mono text-meta"
  probe.textContent = "0000000000"
  document.body.append(probe)
  const { width } = probe.getBoundingClientRect()
  probe.remove()
  return width / 10 || 8
}

export function TableView({ file, viewKey, path, notice }: DataProps) {
  const locale = useLocale()
  const narrow = useNarrow()
  const [settings, put] = useSettings(viewKey)
  const [cell, setCell] = useState<Cell | null>(null)
  const { query, filters, sort, header, delimiter, encoding } = settings
  const work = useDataWork()
  const { parts } = file
  const openKey = parts && JSON.stringify([parts.version, parts.bytes.length, encoding, delimiter])
  const opened = useWorked<OpenTable>(work, openKey, () => ({
    op: "table",
    path,
    bytes: parts?.bytes ?? new Uint8Array(),
    whole: parts?.whole ?? true,
    encoding,
    delimiter,
  }))
  const table = opened.value?.table
  const ask: TableAsk = { query, filters, sort, header, locale }
  const narrowed = query.trim() !== "" || filters.some(filterOn)
  const plain = !narrowed && !sort
  const orderKey = opened.pending || plain ? null : JSON.stringify([opened.key, ask])
  const ordered = useWorked<Uint32Array | null>(work, orderKey, () => ({ op: "order", ask }))
  // biome-ignore lint/correctness/useExhaustiveDependencies: the names follow the language and the widths the font size
  const columns = useMemo(
    () => table && tableColumns(table, header, (n) => t("dataView.column", { n }), cellCharPx()),
    [table, header, locale, narrow],
  )

  if (opened.error) return <ErrorLine className="mx-2.5 my-3">{opened.error}</ErrorLine>
  if (!table || !columns) return <Pending rows={8} className="px-3 py-2" />
  const first = header ? 1 : 0
  const total = Math.max(table.rows - first, 0)
  const order = plain ? null : (ordered.value ?? null)
  const shown = order ? order.length : total
  const rowAt = (at: number): number => (order ? (order[at] as number) : at + first)
  const waiting = opened.pending || (!plain && ordered.pending)
  const picked = cell && cell.at < shown && cell.column < table.columns ? cell : null

  const openMenu = (target: HTMLElement, items: MenuItem[]) => {
    const box = target.getBoundingClientRect()
    menu.set({ x: box.left, y: box.bottom + 4, target, items })
  }
  const sortBy = (next: TableAsk["sort"]) => {
    setCell(null)
    put({ sort: next })
  }
  const columnMenu = (column: number, target: HTMLElement) =>
    openMenu(target, [
      {
        label: t("dataView.sortUp"),
        checked: sort?.column === column && !sort.down,
        run: () => sortBy({ column, down: false }),
      },
      {
        label: t("dataView.sortDown"),
        checked: sort?.column === column && sort.down,
        run: () => sortBy({ column, down: true }),
      },
      { label: t("dataView.sortNone"), checked: sort === null, run: () => sortBy(null) },
      {
        label: t("dataView.filterColumn"),
        section: "filter",
        run: () => put({ filters: [...filters, { column, op: "contains", value: "" }] }),
      },
    ])
  const delimiterName = (value: Delimiter) => t(`dataView.delimiter.${DELIMITER_KEYS[value]}`)
  const options = (target: HTMLElement) =>
    openMenu(target, [
      {
        label: t("dataView.header"),
        checked: header,
        run: () => {
          setCell(null)
          put({ header: !header })
        },
      },
      {
        label: t("dataView.delimiterLabel"),
        section: "read",
        children: [
          {
            label: t("dataView.auto", { found: delimiterName(table.delimiter) }),
            checked: delimiter === "auto",
            run: () => put({ delimiter: "auto" }),
          },
          ...DELIMITERS.map((value) => ({
            label: delimiterName(value),
            checked: delimiter === value,
            run: () => put({ delimiter: value }),
          })),
        ],
      },
      {
        label: t("dataView.encoding"),
        section: "read",
        children: [
          {
            label: t("dataView.auto", { found: ENCODING_NAMES[opened.value?.encoding ?? "utf-8"] }),
            checked: encoding === "auto",
            run: () => put({ encoding: "auto" }),
          },
          ...ENCODINGS.map((value) => ({
            label: ENCODING_NAMES[value],
            checked: encoding === value,
            run: () => put({ encoding: value }),
          })),
        ],
      },
    ])

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-none items-center gap-2 px-3 py-1.5" data-align-controls>
        <ToolbarSearch
          className="min-w-0 flex-1"
          label={t("dataView.search")}
          value={query}
          onChange={(next) => put({ query: next })}
        />
        <span className="flex-none font-sans text-meta text-subtle-foreground tabular-nums" aria-live="polite">
          {narrowed
            ? t("dataView.rowsOf", { shown: shown.toLocaleString(locale), total: total.toLocaleString(locale) })
            : t(total === 1 ? "dataView.rowsOne" : "dataView.rows", { total: total.toLocaleString(locale) })}
        </span>
        <Button
          variant="icon"
          className={TOOLBAR_HEIGHT}
          aria-label={t("dataView.options")}
          title={t("dataView.options")}
          aria-haspopup="menu"
          onClick={(e) => options(e.currentTarget)}
        >
          <Icon name="adjustments-horizontal" />
        </Button>
      </div>
      <TableFilters filters={filters} names={columns.names} onChange={(next) => put({ filters: next })} />
      {notice}
      {table.openQuote && (
        <p className={ARTIFACT_NOTE}>{t("dataView.openQuote", { row: table.openQuote.row - first + 1 })}</p>
      )}
      {ordered.error && <ErrorLine className="px-3 py-1">{ordered.error}</ErrorLine>}
      {table.columns === 0 ? (
        <p className={PLACEHOLDER_LINE}>{t("dataView.empty")}</p>
      ) : (
        <div className={`flex min-h-0 min-w-0 flex-1 flex-col ${staleClass(waiting)}`} aria-busy={waiting || undefined}>
          <TableGrid
            table={table}
            columns={columns}
            rows={shown}
            rowAt={rowAt}
            first={first}
            query={query}
            sort={sort}
            rowHeight={narrow ? 40 : 28}
            viewKey={viewKey}
            picked={picked}
            onPick={setCell}
            onColumn={columnMenu}
          />
        </div>
      )}
      {picked && (
        <ValueStrip
          key={`${picked.at} ${picked.column}`}
          label={`${columns.names[picked.column]} · ${t("dataView.row", { row: rowAt(picked.at) - first + 1 })}`}
          value={() => cellText(table, rowAt(picked.at), picked.column)}
          body={cellText(table, rowAt(picked.at), picked.column)}
          onClose={() => setCell(null)}
        />
      )}
    </div>
  )
}

const DELIMITER_KEYS = { ",": "comma", "\t": "tab", ";": "semicolon", "|": "pipe" } as const

const ENCODING_NAMES: Readonly<Record<Encoding, string>> = {
  "utf-8": "UTF-8",
  gb18030: "GBK / GB18030",
  big5: "Big5",
  shift_jis: "Shift JIS",
  "euc-kr": "EUC-KR",
  "windows-1252": "Windows-1252",
  "utf-16le": "UTF-16 LE",
  "utf-16be": "UTF-16 BE",
}
