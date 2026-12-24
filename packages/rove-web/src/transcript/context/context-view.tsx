import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { Stale, staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { type ReactNode, useEffect, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t, useLocale } from "../../i18n/index.ts"
import { everyVisible } from "../../lib/every-visible.ts"
import type { AppModel } from "../../model.ts"
import { errorMessage } from "../../mods/pages-kit.ts"
import { useStore } from "../../store.ts"
import { BOT_FOLD_TOGGLE } from "../../ui/chat/bot.ts"
import * as s from "../../ui/chat/context.ts"
import { Pending } from "../../ui/controls/stale.tsx"
import { detailed, keptMeter, losesBreakdown, probedMeter } from "./context-percent.ts"

const POLL_MS = 10_000
const PROBED_TTL_MS = 15_000
const MAX_CACHED_METERS = 32
const meterCache = new Map<string, { meter: ContextMeter | null; probedAt: number }>()

function rememberMeter(session: string, meter: ContextMeter | null, probed: boolean): void {
  const prev = meterCache.get(session)
  meterCache.delete(session)
  meterCache.set(session, { meter, probedAt: probed ? Date.now() : (prev?.probedAt ?? 0) })
  if (meterCache.size <= MAX_CACHED_METERS) return
  const oldest = meterCache.keys().next().value
  if (oldest !== undefined) meterCache.delete(oldest)
}
const COLOURS: Readonly<Record<string, string>> = {
  system: "var(--info)",
  system_prompt: "var(--info)",
  system_tools: "var(--success)",
  mcp_tools: "var(--warning)",
  mcp_instructions: "var(--warning)",
  custom_agents: "var(--ink)",
  memory_files: "var(--merged)",
  skills: "var(--muted)",
  messages: "var(--accent)",
  used: "var(--accent)",
}
const SPARE = ["var(--info)", "var(--success)", "var(--warning)", "var(--merged)"] as const

interface ContextItem {
  readonly name: string
  readonly tokens: number
}
interface ContextRow {
  readonly key: string
  readonly tokens: number
  readonly share?: number
  readonly label?: string
  readonly items?: readonly ContextItem[]
  readonly itemCount?: number
  readonly deferred?: true
}
export interface ContextCostItem extends ContextItem {
  readonly path?: string
}
export interface ContextCost extends ContextCostItem {
  readonly kind: "file" | "mcp" | "skills" | "agents"
  readonly count?: number
  readonly items?: readonly ContextCostItem[]
}
export interface ContextMeter {
  readonly percent: number | null
  readonly used: number
  readonly window: number | null
  readonly rows: readonly ContextRow[]
  readonly approximate: boolean
  readonly estimated?: true
  readonly costs?: readonly ContextCost[]
  readonly mcpMissing?: true
}

export const fixedTokens = (meter: ContextMeter): number | null =>
  detailed(meter)
    ? meter.rows.reduce((sum, row) => sum + (row.share === undefined || row.key === "messages" ? 0 : row.tokens), 0)
    : null

export const contextSource = (meter: ContextMeter, engine: string): string =>
  t(meter.estimated ? "context.estimated" : "context.reported", { engine })

type Load = { kind: "loading" } | { kind: "ready"; meter: ContextMeter | null } | { kind: "failed"; error: string }

export function ContextView({ model, task, active }: { model: AppModel; task: TaskRow; active: boolean }) {
  useLocale()
  const conn = useStore(model.client.conn)
  const selection = useStore(model.selection)
  const tabs = useStore(model.tabs)[task.id] ?? []
  const picked = selection.taskId === task.id ? tabs.find((tab) => tab.id === selection.tabId) : undefined
  const tabId = (picked?.kind === "engine" ? picked : tabs.find((tab) => tab.kind === "engine"))?.id ?? null
  const [load, setLoad] = useState<Load>({ kind: "loading" })
  const [probing, setProbing] = useState(false)
  const shown = useRef("")

  useEffect(() => {
    if (!active || conn.state !== "open") return
    const session = `${task.id}::${tabId}`
    const cached = meterCache.get(session)
    if (shown.current !== session) {
      setLoad(cached ? { kind: "ready", meter: cached.meter } : { kind: "loading" })
    }
    shown.current = session
    if (!tabId) {
      setLoad({ kind: "ready", meter: null })
      return
    }
    let live = true
    const read = (probe: boolean) =>
      (probe
        ? probedMeter(model, { taskId: task.id, tabId }, () => live, undefined, true)
        : model.client
            .request<{ meter: ContextMeter | null }>("context.usage", { taskId: task.id, tabId, probe })
            .then((reply) => reply.meter)
      )
        .then((read) => {
          const known = meterCache.get(session)?.meter
          const meter = probe && known && losesBreakdown(read, known) ? known : read
          rememberMeter(session, meter, probe)
          if (live) setLoad({ kind: "ready", meter })
          return meter
        })
        .catch((err) => {
          if (live) setLoad((prev) => (prev.kind === "ready" ? prev : { kind: "failed", error: errorMessage(err) }))
          return undefined
        })
    const probe = () => {
      setProbing(true)
      void read(true).finally(() => live && setProbing(false))
    }
    void read(false).then((meter) => {
      if (!live) return
      const lastProbed = meterCache.get(session)?.probedAt ?? 0
      if ((!detailed(meter) || meter?.mcpMissing) && Date.now() - lastProbed >= PROBED_TTL_MS) probe()
    })
    const stop = everyVisible(POLL_MS, probe)
    return () => {
      live = false
      setProbing(false)
      stop()
    }
  }, [model, active, conn.state, task.id, tabId])

  const session = `${task.id}::${tabId}`
  const engine = task.engine?.name ?? ""
  if (load.kind === "loading") {
    const kept = tabId ? keptMeter(`${task.id}/${tabId}`) : null
    if (kept) return <ContextReading key={session} meter={kept} engine={engine} stale />
    return (
      <div className={s.CTX} data-align-left="panel">
        <Pending rows={1} row="h-5" />
        <span className={s.CTX_PENDING_BAR} />
        <Pending rows={6} />
      </div>
    )
  }
  if (load.kind === "failed")
    return (
      <p className={s.CTX_EMPTY} data-align-left="panel">
        {t("context.failed", { error: load.error })}
      </p>
    )
  if (!load.meter)
    return (
      <p className={s.CTX_EMPTY} data-align-left="panel">
        {t("context.none")}
      </p>
    )
  return <ContextReading key={session} meter={load.meter} engine={engine} probing={probing} />
}

export function ContextPending() {
  return (
    <Button variant="row" className={`${BOT_FOLD_TOGGLE} w-full`} disabled aria-busy aria-label={t("context.loading")}>
      <Chevron right />
      <span className={s.CTX_PENDING_TEXT} />
      <span className={s.CTX_PENDING_BAR} />
    </Button>
  )
}

export function ContextReading({
  meter,
  probing,
  compact,
  brief,
  engine = "",
  stale = false,
  onOpen,
}: {
  meter: ContextMeter
  probing?: boolean
  compact?: boolean
  brief?: ReactNode
  engine?: string
  stale?: boolean
  onOpen?: () => void
}) {
  const [pointed, setPointed] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const shared = meter.rows.filter((row) => row.share !== undefined)
  const colour = (row: ContextRow) =>
    row.share === undefined ? undefined : (COLOURS[row.key] ?? SPARE[shared.indexOf(row) % SPARE.length])
  const labelOf = (row: ContextRow) => {
    const key = `context.part.${row.key}`
    return t(key) === key ? (row.label ?? row.key) : t(key)
  }
  const lit = shared.some((row) => row.key === pointed) ? pointed : null
  const point = (row: ContextRow) => (row.share === undefined ? undefined : () => setPointed(row.key))
  const unpoint = () => setPointed(null)
  const used = `${meter.approximate ? "~" : ""}${tokensText(meter.used)}`
  const summary =
    meter.percent === null
      ? t("context.usedTokens", { tokens: used })
      : t("context.used", { percent: percentText(meter.percent) })
  const capacity = meter.window !== null && (
    <span className="text-muted-foreground">
      {used} / {tokensText(meter.window)}
    </span>
  )
  const bar = (
    <span
      className={s.CTX_BAR}
      role="meter"
      aria-valuenow={Math.round(meter.percent ?? 100)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {shared.map((row) => (
        <span
          key={row.key}
          className={s.ctxSegClass(lit !== null && lit !== row.key)}
          title={labelOf(row)}
          style={{ width: `${row.share}%`, background: colour(row) }}
          onPointerEnter={point(row)}
          onPointerLeave={unpoint}
        />
      ))}
    </span>
  )
  const breakdown = (
    <>
      <ul className={s.CTX_ROWS}>
        {meter.rows.map((row, index) => {
          const label = labelOf(row)
          const hover = { onPointerEnter: point(row), onPointerLeave: unpoint, onFocus: point(row), onBlur: unpoint }
          const rowClass = s.ctxRowClass(lit === row.key)
          const cells = (
            <>
              <span className={s.CTX_SWATCH} style={{ color: colour(row) }} aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
              <span className={s.CTX_NAME}>
                <span className={s.CTX_LABEL} title={label}>
                  {label}
                </span>
                {row.items && <Mark is="fold" className={s.CTX_CHEVRON} />}
              </span>
              <span className={s.CTX_VALUE}>
                {meter.estimated && row.key !== "free" && "~"}
                {tokensText(row.tokens)}
              </span>
              <span className={s.CTX_PCT}>
                {row.deferred
                  ? "—"
                  : shared.length > 0 && percentText((row.tokens / (meter.window ?? meter.used)) * 100)}
              </span>
            </>
          )
          const opens = row.deferred ? !meter.rows[index - 1]?.deferred : row.share === undefined
          const gap = opens ? s.CTX_GAP : undefined
          if (!row.items) {
            return (
              <li key={row.key} className={gap} {...hover}>
                <div className={rowClass}>{cells}</div>
              </li>
            )
          }
          const listed = row.items.reduce((sum, item) => sum + item.tokens, 0)
          const more = (row.itemCount ?? row.items.length) - row.items.length
          return (
            <li key={row.key} className={gap} {...hover}>
              <details className={s.CTX_FOLD}>
                <summary className={`${rowClass} ${s.CTX_SUMMARY}`}>{cells}</summary>
                <ul className={s.CTX_ITEMS}>
                  {row.items.map((item) => (
                    <Item key={item.name} name={item.name} tokens={item.tokens} about={meter.estimated} />
                  ))}
                  {more > 0 && (
                    <Item
                      name={t("context.more", { count: more })}
                      tokens={row.tokens - listed}
                      about={meter.estimated}
                    />
                  )}
                </ul>
              </details>
            </li>
          )
        })}
      </ul>
      {detailed(meter) && <p className={s.CTX_NOTE}>{contextSource(meter, engine)}</p>}
      {meter.mcpMissing && <p className={s.CTX_NOTE}>{t("context.mcpMissing")}</p>}
      {probing && shared.length < 2 && <p className={s.CTX_NOTE}>{t("context.probing")}</p>}
    </>
  )
  if (compact)
    return (
      <Stale stale={stale}>
        <Button
          variant="row"
          className={`${BOT_FOLD_TOGGLE} w-full`}
          aria-label={summary}
          aria-expanded={open}
          onClick={() => {
            if (!open) onOpen?.()
            setOpen(!open)
          }}
        >
          <Chevron right={!open} />
          <span className="flex-none text-ink tabular-nums">{summary}</span>
          {bar}
        </Button>
        <Fold open={open}>
          <div className={s.CTX_INLINE}>
            {capacity}
            {breakdown}
          </div>
        </Fold>
      </Stale>
    )
  const head = (
    <>
      <div className={s.CTX_HEAD}>
        <span className={s.CTX_HEAD_USED}>{summary}</span>
        {capacity}
      </div>
      {bar}
    </>
  )
  if (brief)
    return (
      <div className={s.CTX_BRIEF}>
        {head}
        {brief}
      </div>
    )
  return (
    <div className={`${s.CTX} ${staleClass(stale)}`} data-align-left="panel" aria-busy={stale || undefined}>
      {head}
      {breakdown}
    </div>
  )
}

function Item({ name, tokens: count, about }: ContextItem & { about?: true }) {
  const cut = name.lastIndexOf("/") + 1
  return (
    <li className={s.CTX_ITEM} title={name}>
      <span className={s.CTX_ITEM_NAME}>
        {cut > 0 && <span className={s.CTX_ITEM_DIR}>{name.slice(0, cut)}</span>}
        <span className={cut > 0 ? s.CTX_ITEM_LEAF : s.CTX_ITEM_DIR}>{name.slice(cut)}</span>
      </span>
      <span className={s.CTX_ITEM_VALUE}>
        {about && "~"}
        {tokensText(Math.max(0, count))}
      </span>
      <span className={s.CTX_ITEM_PAD} />
    </li>
  )
}

export function tokensText(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${+(n / 1000).toFixed(1)}k`
  return String(n)
}

export function percentText(n: number): string {
  if (n > 0 && n < 0.1) return "<0.1%"
  return `${n < 10 ? +n.toFixed(1) : Math.round(n)}%`
}
