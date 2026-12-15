import { IconChevronDown, IconChevronUp } from "@tabler/icons-react"
import { type KeyboardEvent, useMemo, useRef, useState } from "react"
import { searchHits } from "./diff-paint.ts"
import type { DiffRow } from "./diff.ts"
import { t } from "./i18n/index.ts"
import { composing } from "./ime.ts"
import { isTouch } from "./key-hints.ts"
import { Button } from "./ui/button.tsx"
import { TextField } from "./ui/text-field.tsx"

export function useDiffSearch(rows: readonly DiffRow[], cursor: number, goto: (row: number) => void) {
  const [query, setQuery] = useState("")
  const [at, setAt] = useState(0)
  const hits = useMemo(() => searchHits(rows, query), [rows, query])
  const hitSet = useMemo(() => new Set(hits), [hits])
  const input = useRef<HTMLInputElement>(null)
  const show = (list: readonly number[], n: number) => {
    const k = (n + list.length) % list.length
    const row = list[k]
    if (row === undefined) return
    setAt(k)
    goto(row)
  }
  return {
    query,
    hits,
    hitSet,
    at,
    input,
    change: (next: string) => {
      setQuery(next)
      const list = searchHits(rows, next)
      show(
        list,
        Math.max(
          0,
          list.findIndex((i) => i >= cursor),
        ),
      )
    },
    step: (by: 1 | -1) => show(hits, at + by),
  }
}

export type DiffSearch = ReturnType<typeof useDiffSearch>

export function DiffSearchField({ search, onDone }: { search: DiffSearch; onDone: () => void }) {
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation()
    if (composing(e)) return
    if (e.key === "Enter") search.step(e.shiftKey ? -1 : 1)
    else if (e.key === "Escape") {
      search.change("")
      onDone()
    } else return
    e.preventDefault()
  }
  return (
    <span className="flex min-w-0 items-center gap-x-1.5 w-narrow:basis-full">
      <TextField
        toolbar
        label={t("review.search")}
        placeholder={t(isTouch() ? "review.search" : "review.searchHint")}
        clearLabel={t("review.searchClear")}
        value={search.query}
        inputRef={search.input}
        onChange={search.change}
        onBlur={() => {}}
        onKeyDown={onKey}
        onClear={() => search.change("")}
      />
      {search.query && (
        <>
          <span className="whitespace-nowrap text-muted-foreground" aria-live="polite">
            {search.hits.length
              ? t("review.searchCount", { n: search.at + 1, total: search.hits.length })
              : t("review.searchNone")}
          </span>
          <Button size="lg" aria-label={t("review.searchPrev")} onClick={() => search.step(-1)}>
            <IconChevronUp className="size-3.5" aria-hidden="true" />
          </Button>
          <Button size="lg" aria-label={t("review.searchNext")} onClick={() => search.step(1)}>
            <IconChevronDown className="size-3.5" aria-hidden="true" />
          </Button>
        </>
      )}
    </span>
  )
}
