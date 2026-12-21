import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Arrive, Fold, Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { Section } from "@sma1lboy/rove-ui/section.tsx"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { RowStatus, TaskRow } from "rove-bridge/protocol"
import { t, useLocale } from "../i18n/index.ts"
import { clock, isFarRun, nextRunLabel } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import {
  BOT_EMPTY,
  BOT_FOLD_LIST,
  BOT_FOLD_TOGGLE,
  BOT_LINE,
  BOT_LINE_LEAD,
  BOT_LINE_META,
  BOT_LINE_MUTED,
  BOT_LINE_ROW,
  BOT_LINE_STACK,
  BOT_LINE_TEXT,
  BOT_REPORT,
} from "../ui/chat/bot.ts"
import { StatusGlyph } from "../ui/status/status-orb.tsx"
import { TONE } from "../ui/status/tone.ts"
import {
  BOT_NEW_MS,
  EMPTY_WORKER_HOLD,
  type WorkerHoldState,
  type WorkerLiveMap,
  botAttentionLabel,
  isWorkerError,
  isWorkerRunning,
  stepWorkerHold,
  workerGlyphStatus,
  workerPrNumber,
} from "./bots.ts"

const RUNNING_STATUS: RowStatus = { kind: "running", since: 0 }

export function workerErrorBadge(row: TaskRow, live?: WorkerLiveMap): { label: string; tone: string } | null {
  if (isWorkerRunning(row, live) || !isWorkerError(row)) return null
  const status = row.rowStatus
  const warning = status?.reason === "restored" || (status?.reason === "rate_limited" && status.autoResumes)
  return { label: botAttentionLabel(status), tone: warning ? TONE.warning : TONE.attention }
}

export function WhenTime({ iso, next = false }: { iso: string; next?: boolean }) {
  const intl = useLocale() === "zh" ? "zh-CN" : "en-US"
  const at = new Date(iso)
  const today = new Date()
  if (next && isFarRun(at))
    return (
      <time dateTime={iso} title={at.toLocaleString(intl)}>
        {nextRunLabel(at)}
      </time>
    )
  return (
    <time dateTime={iso} title={at.toLocaleString(intl)}>
      {clock(at)}
      {at.toDateString() !== today.toDateString() && (
        <span className={next ? "sr-only" : "block"}>
          {next && " "}
          {at.toLocaleDateString(intl, {
            month: "short",
            day: "numeric",
            year: at.getFullYear() === today.getFullYear() ? undefined : "numeric",
          })}
        </span>
      )}
    </time>
  )
}

export function BotFinishedRow({ row, onSelect }: { row: TaskRow; onSelect: () => void }) {
  if (!row.report) return null
  return (
    <Button variant="row" className={BOT_LINE_ROW} data-bot-finished="" onClick={onSelect}>
      <StatusGlyph status={workerGlyphStatus(row)} />
      <span className={BOT_LINE_STACK}>
        <span className="truncate" title={row.label}>
          {row.label}
        </span>
        <span className={BOT_REPORT} title={row.report.summary}>
          {row.report.summary}
        </span>
      </span>
      <span className={BOT_LINE_META}>
        <WhenTime iso={row.report.at} />
      </span>
    </Button>
  )
}

export function BotWorkerRow({
  row,
  live,
  muted = false,
  onSelect,
}: {
  row: TaskRow
  live?: WorkerLiveMap
  muted?: boolean
  onSelect: () => void
}) {
  const err = workerErrorBadge(row, live)
  const prNum = workerPrNumber(row)
  const reported = muted && prNum === undefined && row.report !== null
  const hasMeta = err !== null || prNum !== undefined || reported
  return (
    <Button variant="row" className={muted ? BOT_LINE_MUTED : BOT_LINE_ROW} data-bot-worker="" onClick={onSelect}>
      <StatusGlyph status={workerGlyphStatus(row, live)} />
      <span className={BOT_LINE_TEXT} title={row.label}>
        {row.label}
      </span>
      {hasMeta && (
        <span className={BOT_LINE_META}>
          {err && <span className={err.tone}>{err.label}</span>}
          {prNum !== undefined && <span>#{prNum}</span>}
          {reported && <span>{t("bots.workerReported")}</span>}
        </span>
      )}
    </Button>
  )
}

export function BotWorkingSection({
  model,
  task,
  working,
  step,
  family,
  active,
  stopped,
  finished,
  live,
}: {
  model: AppModel
  task: TaskRow
  working: boolean
  step: string
  family: readonly TaskRow[]
  active: readonly TaskRow[]
  stopped: readonly TaskRow[]
  finished: readonly TaskRow[]
  live?: WorkerLiveMap
}) {
  const holdRef = useRef<WorkerHoldState>(EMPTY_WORKER_HOLD)
  const mounted = useRef(true)
  const timers = useRef<Set<number>>(new Set())
  const [, setTick] = useState(0)
  const [freshIds, setFreshIds] = useState<ReadonlySet<string>>(() => new Set())
  const [stoppedOpen, setStoppedOpen] = useState(false)

  const hold = stepWorkerHold(holdRef.current, active, family, Date.now())
  const arrivedSet = new Set(hold.arrived)
  const visibleIdsRef = useRef<ReadonlySet<string>>(hold.visibleIds)
  visibleIdsRef.current = hold.visibleIds
  const visibleStopped = stopped.filter((row) => !hold.visibleIds.has(row.id))
  const visibleFinished = finished.filter((row) => !hold.visibleIds.has(row.id))

  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      for (const timer of timers.current) window.clearTimeout(timer)
      timers.current.clear()
    }
  }, [])

  useLayoutEffect(() => {
    holdRef.current = hold.state
    if (hold.arrived.length > 0) {
      const added = [...hold.arrived]
      setFreshIds((old) => new Set([...old, ...added]))
      const timer = window.setTimeout(() => {
        timers.current.delete(timer)
        if (!mounted.current) return
        setFreshIds((old) => new Set([...old].filter((id) => !added.includes(id))))
      }, BOT_NEW_MS)
      timers.current.add(timer)
    }
    if (hold.nextExpiry === null) return
    const wait = Math.max(0, hold.nextExpiry - Date.now())
    const expiry = window.setTimeout(() => {
      if (mounted.current) setTick((n) => n + 1)
    }, wait)
    return () => window.clearTimeout(expiry)
  })

  useEffect(() => {
    if (visibleStopped.length === 0 && stoppedOpen) setStoppedOpen(false)
  }, [visibleStopped.length, stoppedOpen])

  return (
    <Section title={t("bots.doing")}>
      {working && (
        <div className={BOT_LINE}>
          <StatusGlyph status={task.rowStatus?.kind === "running" ? task.rowStatus : RUNNING_STATUS} />
          <Swap on={step} className={BOT_LINE_TEXT}>
            <span title={step}>{step}</span>
          </Swap>
        </div>
      )}
      {hold.visible.map((row) => (
        <Arrive
          key={row.id}
          fresh={freshIds.has(row.id) || arrivedSet.has(row.id)}
          leave={() => mounted.current && !visibleIdsRef.current.has(row.id)}
        >
          <BotWorkerRow row={row} live={live} onSelect={() => model.select(row.id)} />
        </Arrive>
      ))}
      {hold.visible.length === 0 && !working && visibleFinished.length === 0 && (
        <p className={BOT_EMPTY}>{t("bots.doingEmpty")}</p>
      )}
      {visibleFinished.map((row) => (
        <BotFinishedRow key={row.id} row={row} onSelect={() => model.select(row.id)} />
      ))}
      {visibleStopped.length > 0 && (
        <div className="flex flex-col" data-bot-stopped-fold="">
          <Button
            variant="row"
            className={BOT_FOLD_TOGGLE}
            aria-expanded={stoppedOpen}
            onClick={() => setStoppedOpen((was) => !was)}
          >
            <span className={BOT_LINE_LEAD}>
              <Chevron right={!stoppedOpen} />
            </span>
            <span className={BOT_LINE_TEXT}>
              {t(working || hold.visible.length > 0 ? "bots.stoppedMore" : "bots.stopped", {
                count: visibleStopped.length,
              })}
            </span>
          </Button>
          <Fold open={stoppedOpen}>
            <div className={BOT_FOLD_LIST}>
              {visibleStopped.map((row) => (
                <BotWorkerRow key={row.id} row={row} live={live} muted onSelect={() => model.select(row.id)} />
              ))}
            </div>
          </Fold>
        </div>
      )}
    </Section>
  )
}
