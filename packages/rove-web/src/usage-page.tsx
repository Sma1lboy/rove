import { type QuotaGroupView, quotaGroups } from "@sma1lboy/rove-core/lib/usage-core.ts"
import { type CSSProperties, type ReactNode, useEffect, useState } from "react"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { errorMessage, fill, usePageFocus, useReload } from "./pages-kit.ts"
import { lastReply, requestRemembered } from "./remembered.ts"
import { formatDuration } from "./routine-run-log.ts"
import { useStore } from "./store.ts"
import { page } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { PAGE_SCROLL } from "./ui/page.ts"
import { BRACKET, USAGE_TONE } from "./ui/shell.ts"
import {
  USG_ACCOUNT,
  USG_ACCOUNT_NAME,
  USG_ACCOUNT_SPENT,
  USG_BAR,
  USG_BARCODE,
  USG_CAPS,
  USG_COLS,
  USG_DAY,
  USG_DIM,
  USG_ENGINE_TONES,
  USG_FAINT,
  USG_FOOT,
  USG_GAUGE,
  USG_HEAD,
  USG_HEAD_SPLIT,
  USG_ITEM,
  USG_ITEM_OPEN,
  USG_LEAD,
  USG_LEADER,
  USG_LEAD_CHART,
  USG_LEGEND,
  USG_LINE,
  USG_MARK,
  USG_NAME,
  USG_PAGE,
  USG_POOLS,
  USG_POOL_CELL,
  USG_POOL_HEAD,
  USG_POOL_STRIP,
  USG_POOL_TONE,
  USG_RULE,
  USG_SEG,
  USG_STRIPE,
  USG_SUB,
  USG_SWATCH,
  USG_TOP,
  USG_TOTAL,
  USG_WINDOW,
  USG_WINDOWS,
} from "./ui/usage.ts"
import {
  type QuotaWindow,
  type Sum,
  type TurnRecord,
  byEngineModel,
  compactTokens,
  lastDays,
  runway,
  topTasks,
} from "./usage-data.ts"
import type { UsageRow } from "./usage-view.tsx"

const DAYS = 14
const LIMIT = 500
const POLL_MS = 30_000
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

type Load<T> =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly value: T }
  | { readonly kind: "failed"; readonly error: string }

function useRead<T>(model: AppModel, op: string, params: Record<string, unknown>, tick: number): Load<T> {
  const cached = lastReply<T>(model, op, params)
  const [state, setState] = useState<Load<T>>(cached ? { kind: "ready", value: cached } : { kind: "loading" })
  const connected = useStore(model.client.conn).state === "open"
  const key = JSON.stringify(params)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `params`; tick is a trigger
  useEffect(() => {
    if (!connected) return
    let live = true
    requestRemembered<T>(model, op, params)
      .then((value) => live && setState({ kind: "ready", value }))
      .catch(
        (err) =>
          live && setState((prev) => (prev.kind === "ready" ? prev : { kind: "failed", error: errorMessage(err) })),
      )
    return () => {
      live = false
    }
  }, [model, op, key, tick, connected])
  return state
}

const Rule = () => <div className={USG_RULE} />

function Item({
  name,
  title,
  sum,
  sub,
  open,
}: { name: ReactNode; title: string; sum: Sum; sub?: string; open?: (() => void) | null }) {
  const lines = (
    <>
      <span className={USG_LINE}>
        <span className={USG_NAME} title={title}>
          {name}
        </span>
        <span className={USG_LEADER} />
        <span>{compactTokens(sum.tokens)}</span>
      </span>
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

const QUOTA_FOLD = 8
const CORE_KINDS = ["session", "weekly_all"]

function QuotaPool({
  name,
  group,
  raw,
  now,
}: { name: string; group: QuotaGroupView; raw: readonly (readonly QuotaWindow[])[]; now: number }) {
  const [all, setAll] = useState(false)
  const labels = [...new Set(group.accounts.flatMap((account) => account.windows.map((window) => window.label)))]
  const rows = group.accounts
    .map((account, i) => {
      const windows = raw[i] ?? []
      const core = windows.filter((window) => CORE_KINDS.includes(window.kind))
      const worst = (core.length > 0 ? core : windows).reduce((a, b) => (b.percent > a.percent ? b : a), windows[0])
      return {
        account,
        windows,
        worst: worst?.percent ?? 0,
        tone: account.windows[worst ? windows.indexOf(worst) : 0]?.tone ?? "ok",
      }
    })
    .sort((a, b) => Number(b.account.active) - Number(a.account.active) || a.worst - b.worst)
  const spent = rows.filter((row) => row.worst >= 100).length
  const paceOf = (window: QuotaWindow | undefined) => {
    const pace = window ? runway(window, now) : null
    if (pace?.kind !== "full" || !window || window.percent >= 100) return ""
    const soon = pace.at - now < 20 * 3_600_000
    return fill(t("usage.full"), {
      time: new Date(pace.at).toLocaleString([], {
        ...(soon ? {} : { weekday: "short" }),
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
    })
  }
  return (
    <div>
      <div className={USG_POOL_HEAD}>
        <span className={USG_CAPS}>{name}</span>
        {group.via && <span className={USG_FAINT}>{t("usage.viaMagpie")}</span>}
        {rows.length > 1 && (
          <>
            <span className={USG_POOL_STRIP} aria-hidden="true">
              {rows.map((row) => (
                <span
                  key={row.account.id}
                  className={`${USG_POOL_CELL} ${USG_POOL_TONE[row.tone] ?? USG_POOL_TONE.ok}`}
                  title={row.account.label}
                />
              ))}
            </span>
            <span className={USG_DIM}>
              {[
                fill(t("usage.poolFree"), { free: rows.length - spent, count: rows.length }),
                spent > 0 ? fill(t("usage.poolSpent"), { count: spent }) : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </>
        )}
      </div>
      {(all ? rows : rows.slice(0, QUOTA_FOLD)).map(({ account, windows, worst }) => (
        <div key={account.id} className={`${USG_ACCOUNT} ${worst >= 100 ? USG_ACCOUNT_SPENT : ""}`}>
          <div className={USG_ACCOUNT_NAME}>
            <span className={`${USG_NAME} ${account.active ? "text-ink" : USG_DIM}`}>
              {account.label || t(`usage.source.${account.source}`)}
            </span>
            <span className={`${USG_NAME} ${USG_FAINT}`}>
              {[
                account.active ? t("usage.inUse") : "",
                account.plan ?? "",
                account.label ? t(`usage.source.${account.source}`) : "",
                account.stale ? t("usage.stale") : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
          <div className={USG_WINDOWS}>
            {labels.map((label) => {
              const i = account.windows.findIndex((window) => window.label === label)
              const window = account.windows[i]
              if (!window) return <div key={label} className={USG_WINDOW} />
              const pace = paceOf(windows[i])
              return (
                <div key={label} className={USG_WINDOW}>
                  <span className={`${USG_NAME} ${USG_FAINT}`}>{label}</span>
                  <span
                    className={USG_GAUGE[window.tone] ?? USG_GAUGE.ok}
                    style={{ "--fill": `${Math.min(100, Math.max(0, window.percent))}%` } as CSSProperties}
                  />
                  <span className={`text-right ${USAGE_TONE[window.tone]}`}>{window.percentText}</span>
                  <span className={`${USG_NAME} ${pace ? "text-warning" : USG_FAINT}`}>{pace || window.resetText}</span>
                </div>
              )
            })}
          </div>
        </div>
      ))}
      {rows.length > QUOTA_FOLD && (
        <Button variant="link" onClick={() => setAll((was) => !was)}>
          {all ? t("usage.showFewer") : fill(t("usage.showAll"), { count: rows.length })}
        </Button>
      )}
    </div>
  )
}

function Quota({ usage, nameOf }: { usage: NonNullable<UsageReply["usage"]>; nameOf: (id: string) => string }) {
  const now = Date.now()
  const groups = quotaGroups(new Map(usage.map((row) => [row.vendor, row])), now)
  if (groups.length === 0) return null
  return (
    <section>
      <h2 className={USG_HEAD}>{t("usage.quota")}</h2>
      <div className={USG_POOLS}>
        {groups.map((group) => {
          const row = usage.find((entry) => entry.vendor === group.vendor)
          const raw = (row?.accounts ?? [{ windows: row?.windows ?? [] }])
            .map((account) => account.windows)
            .filter((windows) => windows.length > 0)
          return (
            <QuotaPool key={group.vendor} name={row?.name || nameOf(group.vendor)} group={group} raw={raw} now={now} />
          )
        })}
      </div>
    </section>
  )
}

export function UsageView({ model }: { model: AppModel }) {
  useLocale()
  const root = usePageFocus()
  const [tick] = useReload(POLL_MS)
  const turns = useRead<TurnsReply>(model, "turns.list", { sinceDays: DAYS, limit: LIMIT }, tick)
  const engines = useRead<{ engines: readonly EngineRow[] }>(model, "engines.list", {}, tick)
  const quota = useRead<UsageReply>(model, "usage.get", {}, tick)
  const payload = useStore(model.tasks)

  const names = engines.kind === "ready" ? engines.value.engines : []
  const nameOf = (id: string) => names.find((engine) => engine.id === id)?.name ?? id
  const findTask = (taskId: string) =>
    payload?.tasks.find((task) => task.id === taskId) ?? payload?.archived?.find((task) => task.id === taskId)
  const titleOf = (taskId: string) => findTask(taskId)?.label ?? t("usage.removedTask")

  const quotaBlock = quota.kind === "ready" && quota.value.usage && <Quota usage={quota.value.usage} nameOf={nameOf} />

  const body = () => {
    if (turns.kind === "loading") return <p className={`m-0 ${USG_DIM}`}>{t("usage.loading")}</p>
    if (turns.kind === "failed")
      return <p className="m-0 text-error">{fill(t("usage.failed"), { error: turns.error })}</p>
    const records = turns.value.turns
    const readers = new Set(turns.value.readers ?? [])
    const window = lastDays(records, Date.now(), DAYS, LIMIT)
    const totals = new Map<string, number>()
    for (const day of window.days)
      for (const [engine, tokens] of Object.entries(day.byEngine))
        totals.set(engine, (totals.get(engine) ?? 0) + tokens)
    const shown = [...totals].sort((a, b) => b[1] - a[1]).map(([engine]) => engine)
    const toneOf = (engine: string) =>
      USG_ENGINE_TONES[Math.max(0, shown.indexOf(engine)) % USG_ENGINE_TONES.length] ?? USG_ENGINE_TONES[0]
    const peak = Math.max(0, ...window.days.map((day) => day.tokens))
    const days = window.days.slice(
      Math.max(
        0,
        window.days.findIndex((day) => day.turns > 0),
      ),
    )
    const total = window.days.reduce<Sum>(
      (sum, day) => ({ turns: sum.turns + day.turns, tokens: sum.tokens + day.tokens, ms: sum.ms + day.ms }),
      { turns: 0, tokens: 0, ms: 0 },
    )
    const uncounted = [
      ...new Set(
        (payload?.tasks ?? []).flatMap((task) =>
          task.engine?.id && !readers.has(task.engine.id) ? [task.engine.id] : [],
        ),
      ),
    ]
    return (
      <>
        <div className={USG_TOP}>
          <div>
            <h1 className={USG_MARK}>
              <span className={BRACKET}>[</span> rove <span className={BRACKET}>]</span>
            </h1>
            <div>
              <span className={USG_CAPS}>{t("usage.receipt")}</span>
              <span className={USG_DIM}>
                {`  ${window.days[0]?.day.slice(5)} → ${window.days.at(-1)?.day.slice(5)}`}
              </span>
            </div>
          </div>
          {records.length > 0 && <Barcode sum={total} />}
        </div>
        <Rule />
        {records.length === 0 ? (
          <>
            <p className={`m-0 ${USG_DIM}`}>{t("usage.empty")}</p>
            {quotaBlock && <Rule />}
            {quotaBlock}
          </>
        ) : (
          <>
            <div className={USG_LEAD}>
              <section>
                <h2 className={USG_HEAD}>{t("usage.total")}</h2>
                <div className={USG_TOTAL}>{compactTokens(total.tokens)}</div>
                <div className={`mt-1.5 ${USG_DIM}`}>
                  {`${fill(t(total.turns === 1 ? "usage.turnsOne" : "usage.turns"), { count: total.turns })} · ${formatDuration(total.ms)}`}
                </div>
              </section>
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
                        <span
                          className={USG_BAR}
                          style={{ "--fill": `${(day.tokens / peak) * 100}%` } as CSSProperties}
                        >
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
            </div>

            <Rule />
            <div className={USG_COLS}>
              <section>
                <h2 className={USG_HEAD}>{t("usage.byModel")}</h2>
                {byEngineModel(records).map((row) => (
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
                <h2 className={USG_HEAD}>{t("usage.topTasks")}</h2>
                {topTasks(records, TOP_TASKS).map((row) => {
                  const live = payload?.tasks.some((task) => task.id === row.taskId)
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
            {quotaBlock && <Rule />}
            {quotaBlock}
          </>
        )}

        <Rule />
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
      </>
    )
  }

  return (
    <div
      className={PAGE_SCROLL}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the page takes the TUI page keys while focused
      tabIndex={0}
      ref={root}
      onKeyDown={(e) => {
        if (e.metaKey || e.ctrlKey || e.altKey || (e.key !== "q" && e.key !== "Escape")) return
        e.preventDefault()
        page.set(null)
      }}
    >
      <div className={USG_PAGE}>{body()}</div>
    </div>
  )
}
