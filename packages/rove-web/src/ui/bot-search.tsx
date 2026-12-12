import { type RefObject, useMemo, useState } from "react"
import { type DraftMatch, draftMatches } from "../draft-matches.ts"
import { t } from "../i18n/index.ts"
import { Button } from "./button.tsx"
import { Fold } from "./motion.tsx"
import { rowClass } from "./row.ts"
import { SEARCH_MARK, SEARCH_NOTE, SEARCH_ROW_META, SEARCH_SNIPPET } from "./search.ts"
import { ToolbarSearch } from "./toolbar-search.tsx"

const PAGE = 12

function revealMatch(field: HTMLTextAreaElement, hit: DraftMatch) {
  const end = hit.start + hit.match.length
  field.focus()
  field.setSelectionRange(hit.start, end)
  if (field.scrollHeight > field.clientHeight) {
    const measure = field.cloneNode(false) as HTMLTextAreaElement
    measure.removeAttribute("id")
    measure.removeAttribute("name")
    measure.setAttribute("aria-hidden", "true")
    measure.tabIndex = -1
    Object.assign(measure.style, {
      position: "fixed",
      visibility: "hidden",
      width: `${field.offsetWidth}px`,
      minHeight: "0",
      height: "0",
    })
    measure.value = field.value.slice(0, end)
    field.after(measure)
    const bottom = measure.scrollHeight
    measure.remove()
    field.scrollTop = bottom - field.clientHeight / 2
  }
  field.scrollIntoView({ block: "nearest" })
}

export function DraftSearch({
  draft,
  field,
  name,
}: { draft: string; field: RefObject<HTMLTextAreaElement | null>; name: string }) {
  const [query, setQuery] = useState("")
  const [limit, setLimit] = useState(PAGE)
  const hits = useMemo(() => draftMatches(draft, query, limit + 1), [draft, query, limit])
  const change = (value: string) => {
    setQuery(value)
    setLimit(PAGE)
  }
  const pick = (hit: DraftMatch) => {
    const el = field.current
    if (!el || el.disabled || el.value.slice(hit.start, hit.start + hit.match.length) !== hit.match) return
    revealMatch(el, hit)
    change("")
  }
  return (
    <>
      <ToolbarSearch
        className="min-w-0 flex-1 motion-safe:animate-fade-in"
        label={t("bots.findDraft", { name })}
        value={query}
        onChange={change}
      />
      <Fold open={!!query.trim()} className="min-w-0 basis-full">
        <div key={query} className="max-h-48 overflow-auto" data-tp-part="draft-matches">
          {!hits.length && <p className={SEARCH_NOTE}>{t("review.searchNone")}</p>}
          {hits.slice(0, limit).map((hit) => (
            <Button key={hit.start} variant="row" className={rowClass({ size: "file" })} onClick={() => pick(hit)}>
              <span className={SEARCH_ROW_META}>{hit.line}</span>
              <span className={SEARCH_SNIPPET}>
                {hit.before}
                <mark className={SEARCH_MARK}>{hit.match}</mark>
                {hit.after}
              </span>
            </Button>
          ))}
          {hits.length > limit && (
            <Button variant="link" onClick={() => setLimit(limit + PAGE)}>
              {t("bots.moreMatches")}
            </Button>
          )}
        </div>
      </Fold>
    </>
  )
}
