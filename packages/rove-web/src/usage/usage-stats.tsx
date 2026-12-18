import { compactTokens } from "@sma1lboy/rove-core/lib/usage-core.ts"
import type { UsageLedgerSnapshot } from "@sma1lboy/rove-core/usage-stats/ledger.ts"
import type { RoveStats } from "@sma1lboy/rove-core/usage-stats/rove.ts"
import {
  type DayStats,
  type TokenSum,
  cacheShare,
  heatLevel,
  summarize,
} from "@sma1lboy/rove-core/usage-stats/summary.ts"
import { type CSSProperties, type ReactNode, useEffect, useMemo, useState } from "react"
import { t } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { fill, useReload } from "../mods/pages-kit.ts"
import { formatDuration } from "../routines/routine-run-log.ts"
import { Button } from "../ui/button.tsx"
import { Chevron } from "../ui/chevron.tsx"
import { Fold } from "../ui/motion.tsx"
import { SectionPending, Stale } from "../ui/stale.tsx"
import { UsageLine, UsageRule } from "../ui/usage-parts.tsx"
import {
  USG_BAR,
  USG_BREAKDOWN,
  USG_COLS,
  USG_DAY_ROW,
  USG_DIM,
  USG_ENGINE_TONES,
  USG_FAINT,
  USG_FIGURE,
  USG_FIGURES,
  USG_FOOT,
  USG_HEAD,
  USG_HEAD_SPLIT,
  USG_HEAT,
  USG_HEAT_SCALE,
  USG_ITEM,
  USG_LEGEND,
  USG_NOTE,
  USG_SEG,
  USG_SUB,
  USG_SWATCH,
  usgHeatCell,
} from "../ui/usage.ts"

interface StatsReply {
  readonly rove: RoveStats | null
  readonly tokens: UsageLedgerSnapshot | null
  readonly scanning: { readonly done: number; readonly total: number } | null
  readonly error: string | null
  readonly windowDays: number
  readonly turnLimit: number
  readonly prices: {
    readonly asOf: string
    readonly sources: readonly { readonly name: string; readonly url: string }[]
  }
}

const SCAN_POLL_MS = 3_000
const IDLE_POLL_MS = 60_000
const DAY_MS = 86_400_000

const short = (day: string) => day.slice(5)
const USD_CENTS = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 })
const USD_WHOLE = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 })
const usd = (n: number) => (n < 100 ? USD_CENTS : USD_WHOLE).format(n)
const percent = (n: number) =>
  n > 0 && n < 0.01 ? "<1%" : n < 1 && n >= 0.995 ? `${Math.floor(n * 1000) / 10}%` : `${Math.round(n * 100)}%`

function span(ms: number): string {
  if (ms < DAY_MS) return formatDuration(ms)
  return fill(t("usage.stats.dayHour"), { d: Math.floor(ms / DAY_MS), h: Math.floor((ms % DAY_MS) / 3_600_000) })
}

const MIX = [
  { key: "input", label: "usage.stats.newInput" },
  { key: "output", label: "usage.stats.output" },
  { key: "cacheRead", label: "usage.stats.cacheRead" },
  { key: "cacheWrite", label: "usage.stats.cacheWrite" },
] as const

const tone = (i: number) => USG_ENGINE_TONES[i % USG_ENGINE_TONES.length] ?? USG_ENGINE_TONES[0]

function parts(sum: TokenSum): string {
  return MIX.map((part) => `${t(part.label)} ${compactTokens(sum[part.key])}`).join(" · ")
}

function money(sum: TokenSum): string {
  const unpriced =
    sum.unpricedTokens > 0 ? fill(t("usage.stats.unpriced"), { tokens: compactTokens(sum.unpricedTokens) }) : ""
  if (sum.cost <= 0) return unpriced || t("usage.stats.noPrice")
  return [usd(sum.cost), unpriced].filter(Boolean).join(" · ")
}

function Figure({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div>
      <div className={USG_FIGURE}>{value}</div>
      <div className={USG_DIM}>{label}</div>
    </div>
  )
}

function EngineSum({ name, sum }: { name: string; sum: TokenSum }) {
  return (
    <div className={USG_ITEM}>
      <UsageLine name={name} value={compactTokens(sum.tokens)} />
      <span className={`block ${USG_SUB}`}>{parts(sum)}</span>
      <span className={`block ${USG_SUB}`}>{money(sum)}</span>
    </div>
  )
}

function Heat({ days }: { days: readonly DayStats[] }) {
  const peak = Math.max(0, ...days.map((day) => day.sum.tokens))
  return (
    <>
      <div className={USG_HEAT} role="img" aria-label={t("usage.stats.intensity")}>
        {days.map((day) => (
          <span
            key={day.day}
            className={usgHeatCell(heatLevel(day.sum.tokens, peak))}
            title={`${short(day.day)} · ${compactTokens(day.sum.tokens)}`}
          />
        ))}
      </div>
      <div className={USG_HEAT_SCALE}>
        <span>{short(days[0]?.day ?? "")}</span>
        <span className="mx-auto flex items-center gap-1">
          {t("usage.stats.less")}
          {[0, 1, 2, 3, 4].map((level) => (
            <span key={level} className={`${usgHeatCell(level)} size-2.5`} />
          ))}
          {t("usage.stats.more")}
        </span>
        <span>{short(days.at(-1)?.day ?? "")}</span>
      </div>
    </>
  )
}

function Mix({ sum }: { sum: TokenSum }) {
  return (
    <>
      <span className={USG_BAR} style={{ "--fill": "100%" } as CSSProperties}>
        {MIX.map(
          (part, i) =>
            sum[part.key] > 0 && (
              <span key={part.key} className={`${USG_SEG} ${tone(i)}`} style={{ flexGrow: sum[part.key] }} />
            ),
        )}
      </span>
      <div className={`mt-2 ${USG_LEGEND}`}>
        {MIX.map((part, i) => (
          <span key={part.key}>
            <span className={`${USG_SWATCH} ${tone(i)}`} />
            {`${t(part.label)} ${compactTokens(sum[part.key])} · ${sum.tokens > 0 ? percent(sum[part.key] / sum.tokens) : "0%"}`}
          </span>
        ))}
      </div>
    </>
  )
}

function Days({ days, nameOf }: { days: readonly DayStats[]; nameOf: (id: string) => string }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const flip = (day: string) =>
    setOpen((now) => {
      const next = new Set(now)
      if (!next.delete(day)) next.add(day)
      return next
    })
  return [...days]
    .reverse()
    .filter((day) => day.sum.tokens > 0)
    .map((day) => (
      <div key={day.day}>
        <Button
          variant="row"
          className={USG_DAY_ROW}
          aria-expanded={open.has(day.day)}
          data-stats-day={day.day}
          onClick={() => flip(day.day)}
        >
          <Chevron right={!open.has(day.day)} className={USG_FAINT} />
          <UsageLine name={short(day.day)} value={compactTokens(day.sum.tokens)} />
          <span className={`text-right ${USG_FAINT}`}>{day.sum.cost > 0 ? usd(day.sum.cost) : "—"}</span>
        </Button>
        <Fold open={open.has(day.day)}>
          <div className={USG_BREAKDOWN}>
            {day.engines.map(({ engine, sum }) => (
              <EngineSum key={engine} name={nameOf(engine)} sum={sum} />
            ))}
          </div>
        </Fold>
      </div>
    ))
}

function Tokens({ reply, nameOf, retry }: { reply: StatsReply; nameOf: (id: string) => string; retry: () => void }) {
  const snap = reply.tokens
  const stats = useMemo(() => (snap ? summarize(snap.rows, snap.since, snap.through) : null), [snap])
  if (!snap || !stats)
    return <SectionPending rows={8} row="h-6" failed={reply.error !== null} error={reply.error ?? ""} onRetry={retry} />
  const share = cacheShare(stats.total)
  if (stats.total.tokens === 0) return <p className={`m-0 ${USG_DIM}`}>{t("usage.stats.empty")}</p>
  return (
    <>
      <div className={USG_FIGURES}>
        <Figure value={compactTokens(stats.total.tokens)} label={t("usage.stats.total")} />
        <Figure value={stats.total.cost > 0 ? usd(stats.total.cost) : "—"} label={t("usage.stats.cost")} />
        <Figure value={stats.activeDays} label={t("usage.stats.activeDays")} />
        <Figure value={share === null ? "—" : percent(share)} label={t("usage.stats.cacheShare")} />
      </div>
      {stats.total.unpricedTokens > 0 && (
        <div className={USG_NOTE}>
          {fill(t("usage.stats.unpriced"), { tokens: compactTokens(stats.total.unpricedTokens) })}
        </div>
      )}
      <div className={`mt-5 ${USG_COLS}`}>
        <section>
          <h2 className={USG_HEAD_SPLIT}>
            {t("usage.stats.intensity")}
            {stats.busiest && (
              <span className={USG_LEGEND}>{fill(t("usage.stats.busiest"), { day: short(stats.busiest.day) })}</span>
            )}
          </h2>
          <Heat days={stats.days} />
        </section>
        <section>
          <h2 className={USG_HEAD}>{t("usage.stats.mix")}</h2>
          <Mix sum={stats.total} />
        </section>
      </div>
      <UsageRule />
      <div className={USG_COLS}>
        <section>
          <h2 className={USG_HEAD}>{t("usage.stats.byEngine")}</h2>
          {stats.engines.map(({ engine, sum }) => (
            <EngineSum key={engine} name={nameOf(engine)} sum={sum} />
          ))}
        </section>
        <section>
          <h2 className={USG_HEAD}>{t("usage.stats.byDay")}</h2>
          <Days days={stats.days} nameOf={nameOf} />
        </section>
      </div>
    </>
  )
}

export function UsageStats({ model, nameOf }: { model: AppModel; nameOf: (id: string) => string }) {
  const [fast, setFast] = useState(true)
  const [tick] = useReload(fast ? SCAN_POLL_MS : IDLE_POLL_MS)
  const [refused, setRefused] = useState(false)
  const read = useRemembered<StatsReply>(model, "usage.stats", refused ? null : {}, {
    cue: tick,
    freshMs: fast ? 0 : 15_000,
  })
  const now = read.value
  const wantFast = !read.failed && (!now?.tokens || now.scanning !== null) && now?.error == null
  useEffect(() => {
    if (wantFast !== fast) setFast(wantFast)
  }, [wantFast, fast])
  useEffect(() => {
    if (read.code === "LOCAL_ONLY" && !refused) setRefused(true)
  }, [read.code, refused])
  if (refused) return <p className={`m-0 ${USG_DIM}`}>{t("usage.stats.localOnly")}</p>
  if (!now)
    return <SectionPending rows={12} row="h-6" failed={read.failed} error={read.error ?? ""} onRetry={read.reload} />
  const rove = now.rove
  const status = now.scanning
    ? fill(t("usage.stats.scanning"), { done: now.scanning.done, total: now.scanning.total })
    : now.tokens
      ? fill(t("usage.stats.updated"), {
          time: new Date(now.tokens.scannedAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }),
        })
      : ""
  return (
    <Stale stale={read.stale} className="flex flex-col">
      {read.failed && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-meta text-error">
          <span>{fill(t("usage.stats.failed"), { error: read.error ?? "" })}</span>
          <Button variant="link" onClick={read.reload}>
            {t("settings.retry")}
          </Button>
        </div>
      )}
      <section>
        <h2 className={USG_HEAD}>{t("usage.stats.rove")}</h2>
        {rove ? (
          <>
            <div className={USG_FIGURES}>
              <Figure value={rove.sessions} label={t("usage.stats.sessions")} />
              <Figure value={span(rove.turnMs)} label={t("usage.stats.agentTime")} />
              <Figure value={rove.linkedPrs} label={t("usage.stats.linkedPrs")} />
            </div>
            {rove.since !== null && (
              <div className={USG_NOTE}>
                {fill(t("usage.stats.since"), { day: new Date(rove.since).toLocaleDateString() })}
              </div>
            )}
          </>
        ) : (
          <SectionPending
            rows={2}
            row="h-6"
            failed={now.error !== null}
            error={now.error ?? ""}
            onRetry={read.reload}
          />
        )}
      </section>
      <UsageRule />
      <section>
        <h2 className={USG_HEAD_SPLIT}>
          {fill(t("usage.stats.tokens"), { days: now.windowDays })}
          <span className={USG_LEGEND} aria-live="polite">
            {status}
          </span>
        </h2>
        <Tokens reply={now} nameOf={nameOf} retry={read.reload} />
      </section>
      {now.error && now.tokens && (
        <p className="m-0 mt-2 text-error">{fill(t("usage.stats.failed"), { error: now.error })}</p>
      )}
      <UsageRule />
      <div className={`${USG_FOOT} flex-col items-start`}>
        <span>{t("usage.stats.scopeTokens")}</span>
        <span>
          {fill(t("usage.stats.scopeCost"), { date: now.prices.asOf })}{" "}
          {now.prices.sources.map((source, i) => (
            <span key={source.url}>
              {i > 0 && " · "}
              <a className="underline" href={source.url} target="_blank" rel="noreferrer">
                {source.name}
              </a>
            </span>
          ))}
        </span>
        <span>{fill(t("usage.stats.scopeRove"), { limit: now.turnLimit.toLocaleString() })}</span>
      </div>
    </Stale>
  )
}
