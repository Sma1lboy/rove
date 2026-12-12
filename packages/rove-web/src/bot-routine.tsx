import type { AutomationRun } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { type ReactNode, useEffect, useRef, useState } from "react"
import type { BridgeClient } from "./bridge.ts"
import { t, useLocale } from "./i18n/index.ts"
import { useCopy } from "./pages-kit.ts"
import { useRunStatusText } from "./routine-run-log.tsx"
import { runErrorText } from "./routine-run-text.ts"
import { routineLook } from "./routines-data.ts"
import { BOT_LINE, BOT_LINE_ROW } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { Chevron } from "./ui/chevron.tsx"
import { Fold } from "./ui/motion.tsx"
import { RT_RUN, RT_RUN_HEAD } from "./ui/routines.ts"
import { LookDots } from "./ui/status-dots.tsx"

export async function recentRuns(client: BridgeClient, id: string) {
  const { runs } = await client.request<{ runs: AutomationRun[] }>("routine.runs", { id })
  return runs.filter((run) => run.automationId === id).slice(0, 3)
}

export function BotRoutine({
  client,
  id,
  name,
  open,
  onToggle,
  control,
  children,
}: {
  client: BridgeClient
  id: string
  name: string
  open: boolean
  onToggle: () => void
  control: ReactNode
  children: ReactNode
}) {
  const [runs, setRuns] = useState<AutomationRun[] | null | undefined>()
  const row = useRef<HTMLDivElement>(null)
  const { common } = useCopy()
  useEffect(() => {
    if (!open) return
    let live = true
    setRuns(undefined)
    recentRuns(client, id).then(
      (value) => live && setRuns(value),
      () => live && setRuns(null),
    )
    const el = row.current
    const observer = new ResizeObserver(() => el?.scrollIntoView({ block: "nearest" }))
    if (el) observer.observe(el)
    return () => {
      live = false
      observer.disconnect()
    }
  }, [open, client, id])
  const label = `${name} · ${t("runLog.title")}`
  return (
    <div ref={row}>
      <div className={BOT_LINE}>
        <Button
          variant="row"
          aria-expanded={open}
          aria-label={label}
          title={label}
          className={`${BOT_LINE_ROW} flex-1`}
          onClick={onToggle}
        >
          {children}
          <Chevron right={!open} className="text-subtle" />
        </Button>
        {control}
      </div>
      <Fold open={open}>
        <div className="space-y-2 py-2 text-meta text-muted" aria-live="polite">
          {runs === undefined ? common.loading : runs === null ? t("runLog.failed") : <RecentRunList runs={runs} />}
        </div>
      </Fold>
    </div>
  )
}

export function RecentRunList({ runs }: { runs: readonly AutomationRun[] }) {
  const status = useRunStatusText()
  const { auto } = useCopy()
  const intl = useLocale() === "zh" ? "zh-CN" : "en-US"
  if (!runs.length) return auto.noRuns
  return runs.map((run) => {
    const reason = run.error
      ? runErrorText(run.error).summary
      : (run.blocked?.detail ??
        (run.status === "dispatch_failed" && run.blocked ? t(`runLog.blocked.${run.blocked.reason}`) : undefined))
    const text = reason || run.response?.text
    return (
      <div key={run.id} className={RT_RUN}>
        <div className={RT_RUN_HEAD}>
          <LookDots look={routineLook(run.status, true)} />
          <span>{status(run)}</span>
          <time className="ml-auto flex-none font-mono text-muted" dateTime={run.at}>
            {new Date(run.at).toLocaleString(intl, {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </time>
        </div>
        {text && (
          <p className={`wrap-anywhere ${reason ? "text-warning" : "text-muted"}`}>
            {text.length > 180 ? `${text.slice(0, 180)}…` : text}
          </p>
        )}
      </div>
    )
  })
}
