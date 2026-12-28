import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { type KeyboardEvent, useLayoutEffect, useMemo, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import { isTouch } from "../keys/key-hints.ts"
import { composing } from "../terminal/composer/ime.ts"
import { searchHits } from "./diff-paint.ts"
import type { DiffRow } from "./diff.ts"

export function useDiffSearch(rows: readonly DiffRow[], cursor: number, goto: (row: number) => void) {
  const [query, setQuery] = useState("")
  const [at, setAt] = useState(0)
  const [open, setOpen] = useState(false)
  const hits = useMemo(() => searchHits(rows, query), [rows, query])
  const hitSet = useMemo(() => new Set(hits), [hits])
  const input = useRef<HTMLInputElement>(null)
  const land = (list: readonly number[], n: number) => {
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
    open,
    show: () => {
      setOpen(true)
      input.current?.focus()
    },
    close: () => {
      setQuery("")
      setOpen(false)
    },
    change: (next: string) => {
      setQuery(next)
      const list = searchHits(rows, next)
      land(
        list,
        Math.max(
          0,
          list.findIndex((i) => i >= cursor),
        ),
      )
    },
    step: (by: 1 | -1) => land(hits, at + by),
  }
}

export type DiffSearch = ReturnType<typeof useDiffSearch>

export function DiffSearchField({ search, onDone }: { search: DiffSearch; onDone: () => void }) {
  const leave = () => {
    search.close()
    onDone()
  }
  const { input } = search
  useLayoutEffect(() => input.current?.focus({ preventScroll: true }), [input])
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation()
    if (composing(e)) return
    if (e.key === "Enter") search.step(e.shiftKey ? -1 : 1)
    else if (e.key === "Escape") leave()
    else return
    e.preventDefault()
  }
  return (
    <span data-diff-search="" className="flex min-w-0 flex-1 items-center gap-0.5 motion-safe:animate-fade-in">
      <TextField
        toolbar
        className="h-7 min-h-0! min-w-0 flex-1 touch:h-10"
        label={t("review.search")}
        placeholder={t(isTouch() ? "review.search" : "review.searchHint")}
        clearLabel={t("review.searchClear")}
        value={search.query}
        inputRef={search.input}
        onChange={search.change}
        onBlur={() => {
          if (!search.query) search.close()
        }}
        onKeyDown={onKey}
        onClear={() => search.change("")}
      />
      {search.query && (
        <>
          <span className="px-1 whitespace-nowrap text-muted-foreground" aria-live="polite">
            {search.hits.length
              ? t("review.searchCount", { n: search.at + 1, total: search.hits.length })
              : t("review.searchNone")}
          </span>
          <Button
            variant="icon"
            title={t("review.searchPrev")}
            aria-label={t("review.searchPrev")}
            onClick={() => search.step(-1)}
          >
            <Icon name="chevron-up" />
          </Button>
          <Button
            variant="icon"
            title={t("review.searchNext")}
            aria-label={t("review.searchNext")}
            onClick={() => search.step(1)}
          >
            <Icon name="chevron-down" />
          </Button>
        </>
      )}
      <Button
        variant="icon"
        title={t("review.searchClose")}
        aria-label={t("review.searchClose")}
        data-align-right="pane-end"
        onClick={leave}
      >
        <Icon name="close" />
      </Button>
    </span>
  )
}
