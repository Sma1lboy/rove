import {
  EMPTY,
  RECEIPT_TURNS,
  type Receipt,
  type Sum,
  type TurnRecord,
  receiptOf,
} from "@sma1lboy/rove-core/usage-stats/receipt.ts"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { type CSSProperties, type ReactNode, useCallback, useMemo, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { closePageOnKey, fill, usePageFocus, useReload } from "../mods/pages-kit.ts"
import { formatDuration } from "../routines/routine-run-log.ts"
import { useStore } from "../store.ts"
import { RoveWordmark } from "../ui/brand/rove-mark.tsx"
import { Pending, SectionPending } from "../ui/controls/stale.tsx"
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
  USG_LEAD,
  USG_LEAD_CHART,
  USG_LEGEND,
  USG_MARK,
  USG_NOTE,
  USG_PAGE,
  USG_SEG,
  USG_STRIPE,
  USG_SUB,
  USG_SWATCH,
  USG_TOP,
  USG_TOTAL,
  USG_USD,
} from "../ui/pages/usage.ts"
import { Page, PageTabs } from "../ui/shell/page-frame.tsx"

import { compactTokens, sumUsd } from "./usage-data.ts"
import { UsageOutcomes } from "./usage-outcomes.tsx"
import { Quota } from "./usage-quota.tsx"
import { UsageSessions } from "./usage-sessions.tsx"
import { UsageStats } from "./usage-stats.tsx"
import type { UsageRow } from "./usage-view.tsx"

const DAYS = 14
const POLL_MS = 30_000
const FRESH_MS = 15_000

interface ReceiptReply extends Receipt {
  readonly readers?: readonly string[]
}

async function olderReceipt(client: BridgeClient): Promise<ReceiptReply> {
  const { turns, readers } = await client.request<{
    readonly turns: readonly TurnRecord[]
    readonly readers?: readonly string[]
  }>("turns.list", { sinceDays: DAYS, limit: RECEIPT_TURNS })
  return { ...receiptOf(turns, Date.now(), DAYS), readers }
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

function Item({ name, title, sum, sub }: { name: ReactNode; title: string; sum: Sum; sub?: string }) {
  return (
    <div className={USG_ITEM}>
      <UsageLine name={name} title={title} value={<TokensAndUsd sum={sum} />} />
      <span className={`block truncate ${USG_SUB}`}>
        {[
          sub,
          fill(t(sum.turns === 1 ? "usage.turnsOne" : "usage.turns"), { count: sum.turns }),
          formatDuration(sum.ms),
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </div>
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
  days: Receipt["days"]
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
  turns,
  payload,
  nameOf,
  sessionsBlock,
  outcomesBlock,
  quotaBlock,
}: {
  turns: ReturnType<typeof useRemembered<ReceiptReply>>
  payload: ReturnType<AppModel["tasks"]["get"]>
  nameOf: (id: string) => string
  sessionsBlock: ReactNode
  outcomesBlock: ReactNode
  quotaBlock: ReactNode
}) {
  const window = turns.value
  const summary = useMemo(() => {
    if (!window) return null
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
    return { shown, peak, days, total }
  }, [window])
  const readersList = window?.readers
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
  if (!window || !summary) {
    if (turns.failed)
      return (
        <div className="flex flex-col">
          <SectionPending failed error={turns.error} onRetry={turns.reload} />
          <UsageRule />
          {sessionsBlock}
          <UsageRule />
          {outcomesBlock}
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
  const { shown, peak, days, total } = summary
  const toneOf = (engine: string) =>
    USG_ENGINE_TONES[Math.max(0, shown.indexOf(engine)) % USG_ENGINE_TONES.length] ?? USG_ENGINE_TONES[0]
  return (
    <Stale stale={turns.stale} className="flex flex-col">
      {turns.failed && <SectionPending failed error={turns.error} onRetry={turns.reload} />}
      <div className={USG_TOP}>
        <div>
          <div className={USG_MARK}>
            <RoveWordmark size={20} />
          </div>
          <div>
            <span className={USG_CAPS}>{t("usage.receipt")}</span>
            <span className={USG_DIM}>{`  ${window.days[0]?.day.slice(5)} → ${window.days.at(-1)?.day.slice(5)}`}</span>
          </div>
        </div>
        {total.turns > 0 && <Barcode sum={total} />}
      </div>
      <UsageRule />
      {total.turns === 0 ? (
        <>
          <p className={`m-0 ${USG_DIM}`}>{t("usage.empty")}</p>
          <UsageRule />
          {sessionsBlock}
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
              <div className={`mt-2 ${USG_DIM}`}>
                {`${fill(t(total.turns === 1 ? "usage.turnsOne" : "usage.turns"), { count: total.turns })} · ${formatDuration(total.ms)} · ${sumUsd(total)}`}
              </div>
            </section>
            <ReceiptChart days={days} shown={shown} peak={peak} toneOf={toneOf} nameOf={nameOf} />
          </div>
          <div className={USG_NOTE}>{fill(t("usage.turnScope"), { days: DAYS, count: RECEIPT_TURNS })}</div>
          <UsageRule />
          {sessionsBlock}
          <UsageRule />
          <section>
            <ListHead title={fill(t("usage.byModel"), { days: DAYS })} />
            <div className={USG_COLS}>
              {window.models.map((row) => (
                <Item
                  key={`${row.engine}\0${row.model}`}
                  name={row.model}
                  title={`${nameOf(row.engine)} · ${row.model}`}
                  sum={row}
                  sub={nameOf(row.engine)}
                />
              ))}
            </div>
          </section>
          <UsageRule />
          {outcomesBlock}
          {quotaBlock && <UsageRule />}
          {quotaBlock}
        </>
      )}
      <UsageRule />
      <div className={USG_FOOT}>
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
  const turns = useRemembered<ReceiptReply>(
    model,
    "usage.receipt",
    { sinceDays: DAYS },
    { cue: tick, freshMs: FRESH_MS, older: olderReceipt },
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
  const quotaBlock = quota.value?.usage && (
    <Stale stale={quota.stale}>
      <Quota model={model} usage={quota.value.usage} nameOf={nameOf} />
    </Stale>
  )

  return (
    <Page
      title={t("usage.title")}
      rootRef={root}
      onKeyDown={closePageOnKey}
      tools={
        <PageTabs
          label={t("usage.view")}
          value={view}
          onChange={setView}
          tabs={[
            { id: "receipt", label: t("usage.tabReceipt") },
            { id: "stats", label: t("usage.tabStats") },
          ]}
        />
      }
    >
      <div className={USG_PAGE}>
        {view === "receipt" ? (
          <ReceiptBody
            turns={turns}
            payload={payload}
            nameOf={nameOf}
            sessionsBlock={<UsageSessions model={model} nameOf={nameOf} />}
            outcomesBlock={<UsageOutcomes model={model} days={DAYS} cue={tick} />}
            quotaBlock={quotaBlock}
          />
        ) : (
          <UsageStats model={model} nameOf={nameOf} />
        )}
      </div>
    </Page>
  )
}
