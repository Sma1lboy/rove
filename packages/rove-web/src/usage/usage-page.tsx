import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { type CSSProperties, type ReactNode, useCallback, useMemo, useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { closePageOnKey, fill, usePageFocus, useReload } from "../mods/pages-kit.ts"
import { formatDuration } from "../routines/routine-run-log.ts"
import { useStore } from "../store.ts"
import { page } from "../ui.ts"
import { RoveWordmark } from "../ui/brand/rove-mark.tsx"
import { Pending } from "../ui/controls/stale.tsx"
import { UsageLine, UsageRule } from "../ui/pages/usage-parts.tsx"
import {
  USG_BAR,
  USG_BARCODE,
  USG_CAPS,
  USG_COLS,
  USG_DAY,
  USG_DIM,
  USG_ENGINE_TONES,
  USG_FAINT,
  USG_FOOT,
  USG_HEAD,
  USG_HEAD_SPLIT,
  USG_ITEM,
  USG_ITEM_OPEN,
  USG_LEAD,
  USG_LEAD_CHART,
  USG_LEGEND,
  USG_MARK,
  USG_PAGE,
  USG_SEG,
  USG_STRIPE,
  USG_SUB,
  USG_SWATCH,
  USG_TABS,
  USG_TOP,
  USG_TOTAL,
  USG_USD,
} from "../ui/pages/usage.ts"
import { PAGE_SCROLL } from "../ui/shell/page.ts"
import {
  EMPTY,
  type Sum,
  type TurnRecord,
  byEngineModel,
  compactTokens,
  lastDays,
  sumUsd,
  topTasks,
} from "./usage-data.ts"
import { UsageOutcomes } from "./usage-outcomes.tsx"
import { Quota } from "./usage-quota.tsx"
import { UsageStats } from "./usage-stats.tsx"
import type { UsageRow } from "./usage-view.tsx"

const DAYS = 14
const LIMIT = 500
const POLL_MS = 30_000
const FRESH_MS = 15_000
const TOP_TASKS = 8

interface TurnsReply {
  readonly turns: readonly TurnRecord[]
  readonly readers?: readonly string[]
}

interface EngineRow {
  readonly id: string
  readonly name: string
}

interface UsageReply {
  readonly usage: readonly UsageRow[] | null
}

function TokensAndUsd({ sum }: { sum: Sum }) {
  return (
    <>
      {compactTokens(sum.tokens)}
      <span className={USG_USD}>{sumUsd(sum)}</span>
    </>
  )
}

function ListHead({ title }: { title: string }) {
  return (
    <h2 className={USG_HEAD_SPLIT}>
      {title}
      <span className={`${USG_LEGEND} ml-auto`}>
        <span>
          {t("usage.tokensHead")}
          <span className={USG_USD}>{t("usage.usdHead")}</span>
        </span>
      </span>
    </h2>
  )
}

function Item({
  name,
  title,
  sum,
  sub,
  open,
}: { name: ReactNode; title: string; sum: Sum; sub?: string; open?: (() => void) | null }) {
  const lines = (
    <>
      <UsageLine name={name} title={title} value={<TokensAndUsd sum={sum} />} />
      <span className={`block truncate ${USG_SUB}`}>
        {[sub, `${sum.turns}t`, formatDuration(sum.ms)].filter(Boolean).join(" · ")}
      </span>
    </>
  )
  return open ? (
    <Button variant="row" className={USG_ITEM_OPEN} onClick={open}>
      {lines}
    </Button>
  ) : (
    <div className={USG_ITEM}>{lines}</div>
  )
}

function Barcode({ sum }: { sum: Sum }) {
  const digits = `${sum.tokens}${sum.turns}${sum.ms}`.repeat(4).slice(0, 36)
  return (
    <div className={USG_BARCODE} aria-hidden="true">
      {[...digits].map((digit, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: stripes have no identity but their place
          key={i}
          className={USG_STRIPE}
          style={{ width: 1 + (Number(digit) % 3), marginRight: 1 + (Number(digit) % 2) }}
        />
      ))}
    </div>
  )
}

function ReceiptChart({
  days,
  shown,
  peak,
  toneOf,
  nameOf,
}: {
  days: ReturnType<typeof lastDays>["days"]
  shown: readonly string[]
  peak: number
  toneOf: (engine: string) => string
  nameOf: (id: string) => string
}) {
  return (
    <section className={USG_LEAD_CHART}>
      <h2 className={USG_HEAD_SPLIT}>
        {t("usage.perDay")}
        {shown.length > 1 && (
          <span className={USG_LEGEND}>
            {shown.map((engine) => (
              <span key={engine}>
                <span className={`${USG_SWATCH} ${toneOf(engine)}`} />
                {nameOf(engine)}
              </span>
            ))}
          </span>
        )}
      </h2>
      {days.map((day) => (
        <div key={day.day} className={USG_DAY}>
          <span className={USG_DIM}>{`${day.day.slice(5)}${day.partial ? "~" : ""}`}</span>
          <span className="flex min-w-0">
            {day.tokens > 0 && peak > 0 && (
              <span className={USG_BAR} style={{ "--fill": `${(day.tokens / peak) * 100}%` } as CSSProperties}>
                {shown.map(
                  (engine) =>
                    (day.byEngine[engine] ?? 0) > 0 && (
                      <span
                        key={engine}
                        className={`${USG_SEG} ${toneOf(engine)}`}
                        style={{ flexGrow: day.byEngine[engine] }}
                      />
                    ),
                )}
              </span>
            )}
          </span>
          {day.turns > 0 && (
            <>
              <span className="text-right">{compactTokens(day.tokens)}</span>
              <span className={`text-right ${USG_FAINT}`}>{`${day.turns}t`}</span>
              <span className={`text-right ${USG_FAINT}`}>{formatDuration(day.ms)}</span>
            </>
          )}
        </div>
      ))}
    </section>
  )
}

function ReceiptBody({
  model,
  turns,
  payload,
  liveTaskIds,
  nameOf,
  titleOf,
  outcomesBlock,
  quotaBlock,
}: {
  model: AppModel
  turns: ReturnType<typeof useRemembered<TurnsReply>>
  payload: ReturnType<AppModel["tasks"]["get"]>
  liveTaskIds: ReadonlySet<string>
  nameOf: (id: string) => string
  titleOf: (taskId: string) => string
  outcomesBlock: ReactNode
  quotaBlock: ReactNode
}) {
  const records = turns.value?.turns
  const summary = useMemo(() => {
    if (!records) return null
    const window = lastDays(records, Date.now(), DAYS, LIMIT)
    const totals = new Map<string, number>()
    for (const day of window.days) {
      for (const [engine, tokens] of Object.entries(day.byEngine)) {
        totals.set(engine, (totals.get(engine) ?? 0) + tokens)
      }
    }
    const shown = [...totals].sort((a, b) => b[1] - a[1]).map(([engine]) => engine)
    const peak = Math.max(0, ...window.days.map((day) => day.tokens))
    const days = window.days.slice(
      Math.max(
        0,
        window.days.findIndex((day) => day.turns > 0),
      ),
    )
    const total = window.days.reduce<Sum>(
      (sum, day) => ({
        turns: sum.turns + day.turns,
        tokens: sum.tokens + day.tokens,
        ms: sum.ms + day.ms,
        usd: sum.usd + day.usd,
        unpriced: sum.unpriced + day.unpriced,
      }),
      EMPTY,
    )
    const models = byEngineModel(records)
    const top = topTasks(records, TOP_TASKS)
    return { window, shown, peak, days, total, models, top }
  }, [records])
  const readersList = turns.value?.readers
  const uncounted = useMemo(() => {
    const readers = new Set(readersList ?? [])
    return [
      ...new Set(
        (payload?.tasks ?? []).flatMap((task) =>
          task.engine?.id && !readers.has(task.engine.id) ? [task.engine.id] : [],
        ),
      ),
    ]
  }, [payload?.tasks, readersList])
  if (!turns.value || !summary) {
    if (turns.failed)
      return (
        <div className="flex flex-col">
          <div className="flex flex-wrap items-center gap-2 text-error">
            <span>{fill(t("usage.failed"), { error: turns.error ?? "" })}</span>
            <Button variant="link" onClick={turns.reload}>
              {t("settings.retry")}
            </Button>
          </div>
          {quotaBlock && (
            <>
              <UsageRule />
              {quotaBlock}
            </>
          )}
        </div>
      )
    return <Pending rows={12} row="h-6" />
  }
  const { window, shown, peak, days, total, models, top } = summary
  const toneOf = (engine: string) =>
    USG_ENGINE_TONES[Math.max(0, shown.indexOf(engine)) % USG_ENGINE_TONES.length] ?? USG_ENGINE_TONES[0]
  return (
    <Stale stale={turns.stale} className="flex flex-col">
      {turns.failed && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-meta text-error">
          <span>{fill(t("usage.failed"), { error: turns.error ?? "" })}</span>
          <Button variant="link" onClick={turns.reload}>
            {t("settings.retry")}
          </Button>
        </div>
      )}
      <div className={USG_TOP}>
        <div>
          <h1 className={USG_MARK}>
            <RoveWordmark size={20} />
          </h1>
          <div>
            <span className={USG_CAPS}>{t("usage.receipt")}</span>
            <span className={USG_DIM}>{`  ${window.days[0]?.day.slice(5)} → ${window.days.at(-1)?.day.slice(5)}`}</span>
          </div>
        </div>
        {(records?.length ?? 0) > 0 && <Barcode sum={total} />}
      </div>
      <UsageRule />
      {(records?.length ?? 0) === 0 ? (
        <>
          <p className={`m-0 ${USG_DIM}`}>{t("usage.empty")}</p>
          <UsageRule />
          {outcomesBlock}
          {quotaBlock && <UsageRule />}
          {quotaBlock}
        </>
      ) : (
        <>
          <div className={USG_LEAD}>
            <section>
              <h2 className={USG_HEAD}>{t("usage.total")}</h2>
              <div className={USG_TOTAL}>{compactTokens(total.tokens)}</div>
              <div className={`mt-1.5 ${USG_DIM}`}>
                {`${fill(t(total.turns === 1 ? "usage.turnsOne" : "usage.turns"), { count: total.turns })} · ${formatDuration(total.ms)} · ${sumUsd(total)}`}
              </div>
            </section>
            <ReceiptChart days={days} shown={shown} peak={peak} toneOf={toneOf} nameOf={nameOf} />
          </div>
          <UsageRule />
          <div className={USG_COLS}>
            <section>
              <ListHead title={t("usage.byModel")} />
              {models.map((row) => (
                <Item
                  key={`${row.engine}\0${row.model}`}
                  name={row.model}
                  title={`${nameOf(row.engine)} · ${row.model}`}
                  sum={row}
                  sub={nameOf(row.engine)}
                />
              ))}
            </section>
            <section>
              <ListHead title={t("usage.topTasks")} />
              {top.map((row) => {
                const live = liveTaskIds.has(row.taskId)
                const title = titleOf(row.taskId)
                return (
                  <Item
                    key={row.taskId}
                    name={live ? title : <span className={USG_FAINT}>{title}</span>}
                    title={title}
                    sum={row}
                    open={
                      live
                        ? () => {
                            page.set(null)
                            model.select(row.taskId)
                          }
                        : null
                    }
                  />
                )
              })}
            </section>
          </div>
          <UsageRule />
          {outcomesBlock}
          {quotaBlock && <UsageRule />}
          {quotaBlock}
        </>
      )}
      <UsageRule />
      <div className={USG_FOOT}>
        <span>{fill(t("usage.range"), { days: DAYS })}</span>
        {window.cutoff && (
          <span>{fill(t("usage.cutoff"), { count: window.cutoff.count, day: window.cutoff.day.slice(5) })}</span>
        )}
        {uncounted.length > 0 && (
          <span>{fill(t("usage.noReader"), { engines: uncounted.map(nameOf).join(", ") })}</span>
        )}
        <span className={`${USG_CAPS} ml-auto`}>{t("usage.thanks")}</span>
      </div>
    </Stale>
  )
}

export function UsageView({ model }: { model: AppModel }) {
  useLocale()
  const root = usePageFocus()
  const [view, setView] = useState<"receipt" | "stats">("receipt")
  const [tick] = useReload(POLL_MS)
  const turns = useRemembered<TurnsReply>(
    model,
    "turns.list",
    { sinceDays: DAYS, limit: LIMIT },
    { cue: tick, freshMs: FRESH_MS },
  )
  const engines = useRemembered<{ engines: readonly EngineRow[] }>(
    model,
    "engines.list",
    { all: true },
    { cue: tick, freshMs: FRESH_MS },
  )
  const quota = useRemembered<UsageReply>(model, "usage.get", {}, { cue: tick, freshMs: FRESH_MS })
  const payload = useStore(model.tasks)

  const names = engines.value?.engines
  const nameById = useMemo(() => new Map((names ?? []).map((engine) => [engine.id, engine.name])), [names])
  const nameOf = useCallback((id: string) => nameById.get(id) ?? id, [nameById])
  const liveTaskIds = useMemo(() => new Set((payload?.tasks ?? []).map((task) => task.id)), [payload?.tasks])
  const labelByTaskId = useMemo(() => {
    const map = new Map<string, string>()
    for (const task of payload?.archived ?? []) map.set(task.id, task.label)
    for (const task of payload?.tasks ?? []) map.set(task.id, task.label)
    return map
  }, [payload?.tasks, payload?.archived])
  const titleOf = useCallback((taskId: string) => labelByTaskId.get(taskId) ?? t("usage.removedTask"), [labelByTaskId])

  const quotaBlock = quota.value?.usage && (
    <Stale stale={quota.stale}>
      <Quota model={model} usage={quota.value.usage} nameOf={nameOf} />
    </Stale>
  )

  return (
    <div
      className={PAGE_SCROLL}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the page takes the TUI page keys while focused
      tabIndex={0}
      ref={root}
      onKeyDown={closePageOnKey}
    >
      <div className={USG_PAGE}>
        <Tabs
          boxed
          className={USG_TABS}
          label={t("usage.view")}
          value={view}
          onChange={setView}
          tabs={[
            { id: "receipt", label: t("usage.tabReceipt") },
            { id: "stats", label: t("usage.tabStats") },
          ]}
        />
        {view === "receipt" ? (
          <ReceiptBody
            model={model}
            turns={turns}
            payload={payload}
            liveTaskIds={liveTaskIds}
            nameOf={nameOf}
            titleOf={titleOf}
            outcomesBlock={<UsageOutcomes model={model} days={DAYS} cue={tick} />}
            quotaBlock={quotaBlock}
          />
        ) : (
          <UsageStats model={model} nameOf={nameOf} />
        )}
      </div>
    </div>
  )
}
