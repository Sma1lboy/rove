import { type BotGroup, type GroupFound, type GroupHit, foldText, searchTerms } from "@sma1lboy/rove-core/bots/group.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useEffect, useRef, useState } from "react"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { clock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { Pending } from "../ui/controls/stale.tsx"
import { ToolbarSearch } from "../ui/controls/toolbar-search.tsx"
import {
  SEARCH_MARK,
  SEARCH_NOTE,
  SEARCH_ROW_HEAD,
  SEARCH_ROW_META,
  SEARCH_ROW_TITLE,
  SEARCH_SNIPPET,
  searchRowClass,
} from "../ui/shell/search.ts"
import { dayLine } from "./bot-group-messages.ts"

interface Found {
  readonly q: string
  readonly hits: readonly GroupHit[]
  readonly reachedAt?: number
  readonly next?: number
  readonly unread?: number
  readonly state: "idle" | "busy" | "done" | "failed" | "gone"
  readonly picked?: string
}

const IDLE: Found = { q: "", hits: [], state: "idle" }
const WAIT_MS = 250
const ROUNDS = 5
const ENOUGH = 20
const KEPT = 6
const kept = new Map<string, Found>()

export const forgetSearch = (id: string) => kept.delete(id)

const worth = (q: string) => {
  const text = q.trim()
  return text.length >= 2 || /[\u0080-\uffff]/.test(text)
}

export function marked(text: string, query: string): (string | { hit: string })[] {
  const low = foldText(text)
  if (low.length !== text.length) return [text]
  const terms = searchTerms(query).sort((a, b) => b.length - a.length)
  const out: (string | { hit: string })[] = []
  let from = 0
  for (let at = 0; at < text.length; ) {
    const term = terms.find((x) => low.startsWith(x, at))
    if (!term) {
      at++
      continue
    }
    if (at > from) out.push(text.slice(from, at))
    out.push({ hit: text.slice(at, at + term.length) })
    at += term.length
    from = at
  }
  if (from < text.length) out.push(text.slice(from))
  return out
}

export function SearchPane(props: {
  model: AppModel
  group: BotGroup
  locale: string
  open: (ref: string) => void
  gone: () => void
}) {
  const { model, group } = props
  const [found, setFound] = useState<Found>(() => kept.get(group.id) ?? IDLE)
  const run = useRef(0)
  useEffect(() => {
    kept.delete(group.id)
    kept.set(group.id, found)
    if (kept.size > KEPT) kept.delete(kept.keys().next().value as string)
  }, [group.id, found])
  useEffect(
    () => () => {
      run.current++
    },
    [],
  )
  const scan = async (q: string, had: readonly GroupHit[], before?: number) => {
    const mine = ++run.current
    let hits = had
    let at: { reachedAt?: number; next?: number } = { reachedAt: before ? found.reachedAt : undefined, next: before }
    let unread = before ? (found.unread ?? 0) : 0
    setFound((now) => ({ ...now, q, hits, state: "busy" }))
    try {
      for (let round = 0; round < ROUNDS && (round === 0 || (at.next && hits.length - had.length < ENOUGH)); round++) {
        const got = await model.client.request<GroupFound>("bots.groupSearch", {
          id: group.id,
          q: q.trim(),
          ...(at.next && { before: at.next }),
        })
        if (run.current !== mine) return
        hits = [...hits, ...got.hits]
        at = { reachedAt: got.reachedAt, next: got.next }
        unread += got.unread ?? 0
        setFound((now) => ({ ...now, q, hits, ...at, unread, state: "busy" }))
      }
      setFound((now) => ({ ...now, q, hits, reachedAt: at.reachedAt, next: at.next, unread, state: "done" }))
    } catch (err) {
      if (run.current !== mine) return
      const gone = err instanceof BridgeRequestError && err.code === "NOT_FOUND"
      setFound((now) => ({ ...now, q, hits, reachedAt: at.reachedAt, next: at.next, state: gone ? "gone" : "failed" }))
      if (gone) props.gone()
    }
  }
  const timer = useRef(0)
  const type = (q: string) => {
    window.clearTimeout(timer.current)
    run.current++
    if (!worth(q)) return setFound({ ...IDLE, q })
    setFound({ q, hits: [], state: "busy" })
    timer.current = window.setTimeout(() => void scan(q, []), WAIT_MS)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const { q, hits, state } = found
  const day = found.reachedAt ? dayLine(found.reachedAt, props.locale) : ""
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 px-3.5 pt-3" data-group-search={state}>
      <ToolbarSearch
        size="form"
        autoFocus
        label={t("bots.searchField")}
        value={q}
        onChange={type}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !worth(q)) return
          window.clearTimeout(timer.current)
          void scan(q, [])
        }}
      />
      <div className="-mx-1.5 min-h-0 overflow-y-auto" aria-live="polite">
        {state === "idle" && <p className={SEARCH_NOTE}>{t("bots.searchScope", { name: group.name })}</p>}
        {state === "gone" && <p className={SEARCH_NOTE}>{t("bots.groupGone")}</p>}
        {state === "done" && !hits.length && !found.next && !found.unread && (
          <p className={SEARCH_NOTE} data-search-none="">
            {t("bots.searchNone", { q: q.trim(), name: group.name })}
          </p>
        )}
        {hits.length > 0 && (
          <ul className="m-0 flex list-none flex-col p-0">
            {hits.map((hit) => (
              <li key={hit.ref}>
                <Button
                  variant="row"
                  className={searchRowClass(found.picked === hit.ref)}
                  data-search-hit={hit.ref}
                  onClick={() => {
                    setFound((now) => ({ ...now, picked: hit.ref }))
                    props.open(hit.ref)
                  }}
                >
                  <span className={SEARCH_ROW_HEAD}>
                    <strong className={`${SEARCH_ROW_TITLE} font-medium`}>
                      {hit.member?.name ?? t("bots.you")}
                      {hit.thread && <span className={`ml-2 ${SEARCH_ROW_META}`}>{t("bots.searchThread")}</span>}
                    </strong>
                    <span className={SEARCH_ROW_META}>
                      {hit.count > 1 && `×${hit.count} · `}
                      {hit.at ? `${dayLine(hit.at, props.locale)} ${clock(hit.at)}` : ""}
                    </span>
                  </span>
                  <span className={SEARCH_SNIPPET}>
                    {marked(hit.text, q).map((part, i) =>
                      typeof part === "string" ? (
                        part
                      ) : (
                        // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed line
                        <mark key={i} className={SEARCH_MARK}>
                          {part.hit}
                        </mark>
                      ),
                    )}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        )}
        {state === "busy" && !hits.length && <Pending rows={3} />}
      </div>
      <div className="-mx-1.5 flex-none pb-3" aria-live="polite">
        {state !== "idle" && state !== "gone" && (hits.length > 0 || found.next || state === "failed") && (
          <p
            className={SEARCH_NOTE}
            data-search-reach={found.next ? "part" : state === "failed" ? "failed" : found.unread ? "gaps" : "all"}
          >
            {found.next || state === "failed"
              ? day
                ? t("bots.searchPart", { count: hits.length, date: day })
                : ""
              : state === "done" && !found.unread && t("bots.searchAll", { count: hits.length })}
          </p>
        )}
        {!!found.unread && state !== "idle" && (
          <div className="mx-1.5">
            <ErrorLine>
              <span data-search-unread={found.unread}>{t("bots.searchUnread", { count: found.unread })}</span>
            </ErrorLine>
          </div>
        )}
        {state === "failed" && (
          <div className="mx-1.5">
            <ErrorLine>
              <span data-search-failed="">{t("bots.searchFailed")}</span>
            </ErrorLine>
          </div>
        )}
        {hits.length > 0 && (state === "failed" || !!found.unread) && (
          <p className={SEARCH_NOTE} data-search-kept="">
            {t("bots.searchKept")}
          </p>
        )}
        {(state === "failed" || (state === "done" && found.next)) && (
          <Button size="sm" className="mx-1.5 mt-1" data-search-more="" onClick={() => void scan(q, hits, found.next)}>
            {t(state === "failed" ? "bots.searchRetry" : "bots.searchMore")}
          </Button>
        )}
      </div>
    </div>
  )
}
