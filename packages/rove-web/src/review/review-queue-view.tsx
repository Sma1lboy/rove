import { relativeAge } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { codeText } from "@sma1lboy/rove-ui/code-text.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useRef, useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { recall, remember, replyAge, requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { errorMessage, usePageFocus, usePageKeys } from "../mods/pages-kit.ts"
import { SourceSwitch } from "../rail/source-switch.tsx"
import { useNarrow } from "../shell/layout.ts"
import { openNewSessionFrom, page, toast } from "../ui.ts"
import { Pending } from "../ui/controls/stale.tsx"
import { PhonePage } from "../ui/phone/phone.tsx"
import {
  PAGE_SCROLL,
  PAGE_TITLE,
  PG_GROW,
  PG_LIST,
  PG_NOTICE,
  PG_PENDING,
  PG_ROW_LINE,
  PG_ROW_SUB,
  PG_ROW_WHEN,
  SOURCE_TOP,
  pgRowClass,
  pgRowNameClass,
} from "../ui/shell/page.ts"
import { type ReviewPr, type ReviewQueueReply, reviewSeed } from "./review-queue.ts"

const CHECKS = {
  passing: "reviewQueue.checksPassing",
  failing: "reviewQueue.checksFailing",
  pending: "reviewQueue.checksPending",
} as const
const GH_REASON = {
  missing: "reviewQueue.gh.missing",
  unauthenticated: "reviewQueue.gh.unauthenticated",
  failed: "reviewQueue.gh.failed",
} as const

function Row(props: {
  pr: ReviewPr
  at: boolean
  now: number
  busy: boolean
  index: number
  onPick: () => void
  onReview: () => void
}) {
  const { pr } = props
  const created = Date.parse(pr.createdAt)
  const tags = [
    pr.isDraft ? t("reviewQueue.draft") : "",
    pr.fork ? t("reviewQueue.fork") : "",
    pr.checks ? t(CHECKS[pr.checks]) : "",
  ]
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the page's keys (j/k) move the cursor
    <div data-row={props.index} className={pgRowClass(props.at)} onClick={props.onPick}>
      <span className={PG_ROW_LINE}>
        <span className={pgRowNameClass(false)}>{pr.title}</span>
        <span className={PG_ROW_WHEN}>{Number.isFinite(created) ? relativeAge(created, props.now) : ""}</span>
        <Button disabled={props.busy} onClick={props.onReview}>
          {t("reviewQueue.start")}
        </Button>
      </span>
      <span className={PG_ROW_SUB}>
        <span className={PG_GROW}>
          {[`${pr.nameWithOwner.split("/")[1]}#${pr.number}`, pr.author, ...tags].filter(Boolean).join(" · ")}
        </span>
        <span className="tabular-nums">
          +{pr.additions} −{pr.deletions}
        </span>
      </span>
    </div>
  )
}

const FRESH_MS = 15_000

export function ReviewQueueView({ model }: { model: AppModel }) {
  useLocale()
  const c = model.client
  const [kept] = useState(() => recall<ReviewQueueReply>(c, "review.queue", {}))
  const [reply, setReply] = useState<ReviewQueueReply | null>(kept.value ?? null)
  const [stale, setStale] = useState(() => {
    if (kept.value === undefined) return false
    if (kept.kept) return true
    const age = replyAge(c, "review.queue", {})
    return age === null || age >= FRESH_MS
  })
  const [error, setError] = useState<string | null>(null)
  const [cursor, setCursor] = useState(0)
  const [busy, setBusy] = useState<number | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const refresh = useRef(false)
  const root = usePageFocus()
  const list = useRef<HTMLDivElement>(null)
  const phone = useNarrow()

  // biome-ignore lint/correctness/useExhaustiveDependencies: tick is a trigger the body doesn't read
  useEffect(() => {
    let live = true
    const forced = refresh.current
    refresh.current = false
    setError(null)
    const req = forced
      ? c
          .request<ReviewQueueReply>("review.queue", { refresh: true })
          .then((res) => remember(c, "review.queue", {}, res))
      : requestRemembered<ReviewQueueReply>(c, "review.queue", {}, { freshMs: FRESH_MS })
    req
      .then((res) => {
        if (!live) return
        setReply(res)
        setStale(false)
      })
      .catch((err: unknown) => {
        if (!live) return
        setError(errorMessage(err))
        setReply({ prs: [], other: 0 })
        setStale(false)
      })
    return () => {
      live = false
    }
  }, [c, tick])

  const rows = reply?.prs ?? []
  const at = Math.min(cursor, Math.max(0, rows.length - 1))
  useEffect(() => {
    list.current?.querySelector(`[data-row="${at}"]`)?.scrollIntoView({ block: "nearest" })
  }, [at])

  const review = async (pr: ReviewPr) => {
    if (busy !== null) return
    setBusy(pr.number)
    setNotice(t("reviewQueue.preparing", { number: pr.number }))
    try {
      const { ref } = await c.request<{ ref: string }>("review.prepare", { repo: pr.repo, number: pr.number })
      openNewSessionFrom(
        reviewSeed(
          pr,
          ref,
          t("reviewQueue.prompt", {
            number: pr.number,
            repo: pr.nameWithOwner,
            title: pr.title,
            url: pr.url,
            head: pr.headRef,
            base: pr.baseRef,
          }),
        ),
      )
    } catch (err) {
      toast(t("reviewQueue.failed", { number: pr.number, error: errorMessage(err) }), "error")
    } finally {
      setBusy(null)
      setNotice(null)
    }
  }

  usePageKeys((e) => {
    if (e.ctrlKey) {
      if (e.key !== "c") return false
      page.set(null)
      return true
    }
    switch (e.key) {
      case "Escape":
      case "q":
        page.set(null)
        return true
      case "j":
      case "ArrowDown":
        setCursor(Math.min(rows.length - 1, at + 1))
        return true
      case "k":
      case "ArrowUp":
        setCursor(Math.max(0, at - 1))
        return true
      case "r":
        refresh.current = true
        setTick((n) => n + 1)
        return true
      case "Enter": {
        const pr = rows[at]
        if (pr) void review(pr)
        return true
      }
      default:
        return false
    }
  })

  const now = Date.now()
  const body = (
    <>
      {error ? (
        <p className="text-error">
          {error} <Button onClick={() => setTick((n) => n + 1)}>{t("settings.retry")}</Button>
        </p>
      ) : reply === null ? (
        <Pending rows={6} row="h-11" className={PG_PENDING} />
      ) : reply.reason ? (
        <p className="text-muted-foreground">{codeText(t(GH_REASON[reply.reason]))}</p>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground">{t("reviewQueue.empty")}</p>
      ) : (
        <div className={`${PG_LIST} ${staleClass(stale)}`} aria-busy={stale || undefined} ref={list}>
          {rows.map((pr, index) => (
            <Row
              key={`${pr.nameWithOwner}#${pr.number}`}
              pr={pr}
              index={index}
              at={index === at}
              now={now}
              busy={busy !== null}
              onPick={() => setCursor(index)}
              onReview={() => void review(pr)}
            />
          ))}
        </div>
      )}
      {reply && reply.other > 0 && (
        <p className={`text-muted-foreground ${PG_NOTICE}`}>{t("reviewQueue.other", { count: reply.other })}</p>
      )}
      {notice && <p className={`text-muted-foreground ${PG_NOTICE}`}>{notice}</p>}
    </>
  )
  if (phone)
    return (
      <PhonePage title={t("reviewQueue.title")} rootRef={root}>
        <SourceSwitch />
        {body}
      </PhonePage>
    )
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: the page takes the TUI page keys while focused
    <div className={PAGE_SCROLL} tabIndex={0} ref={root}>
      <div className={SOURCE_TOP}>
        <h1 className={`${PAGE_TITLE} min-w-0 flex-1`}>{t("reviewQueue.title")}</h1>
        <SourceSwitch />
      </div>
      {body}
    </div>
  )
}
