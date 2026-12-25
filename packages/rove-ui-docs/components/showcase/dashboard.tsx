"use client"
import { SHOWCASE_COPY } from "@/components/showcase/copy"
import { useLang } from "@/lib/use-lang"
import { type AgentState, AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ChatRow } from "@sma1lboy/rove-ui/chat-row.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { reducedMotion } from "@sma1lboy/rove-ui/motion.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { PENDING_BLOCK, Pending } from "@sma1lboy/rove-ui/stale.tsx"
import { StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"
import { showToast } from "@sma1lboy/rove-ui/toaster.tsx"
import { type ReactNode, useEffect, useState } from "react"

const RANGES = ["7d", "30d", "90d"] as const
type Range = (typeof RANGES)[number]

const DATA: Record<
  Range,
  {
    readonly stats: readonly (readonly [value: string, delta: number])[]
    readonly bars: readonly number[]
  }
> = {
  "7d": {
    stats: [
      ["38", 12],
      ["24", 9],
      ["4.1M", -6],
      ["42s", -11],
    ],
    bars: [4, 7, 5, 9, 8, 2, 3],
  },
  "30d": {
    stats: [
      ["161", 21],
      ["97", 14],
      ["18.6M", 8],
      ["47s", -4],
    ],
    bars: [31, 44, 39, 47],
  },
  "90d": {
    stats: [
      ["472", 34],
      ["288", 30],
      ["55.2M", 19],
      ["51s", 3],
    ],
    bars: [121, 168, 183],
  },
}

const RUNNING: readonly (readonly [branch: string, state: AgentState])[] = [
  ["fix/refund-rounding", "executing"],
  ["feat/session-search", "reading"],
  ["feat/settings-zh", "verifying"],
]
const FAILED = 2

function Panel({ title, aside, className = "", children }: { title: string; aside?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`flex min-w-0 flex-col gap-3 rounded-panel bg-panel p-4 ${className}`}>
      <div className="flex min-h-7 items-center justify-between gap-2 pl-1">
        <h2 className="truncate font-semibold text-title">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

export function DashboardPage() {
  const { lang, t: { site: c } } = useLang()
  const all = SHOWCASE_COPY[lang]
  const t = all.dashboard
  const [range, setRange] = useState<Range>("7d")
  const [loading, setLoading] = useState(false)
  const [running, setRunning] = useState(RUNNING)
  const { stats, bars } = DATA[range]
  const top = Math.max(...bars)

  useEffect(() => {
    if (!loading) return
    const timer = setTimeout(() => setLoading(false), 500)
    return () => clearTimeout(timer)
  }, [loading])
  const pick = (next: Range) => {
    setRange(next)
    setLoading(!reducedMotion())
  }

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-y-auto bg-canvas text-body text-foreground">
      <div className="mx-auto flex w-full max-w-280 flex-col gap-3 p-6 w-narrow:p-4">
        <header className="flex flex-wrap items-end justify-between gap-3 pb-1">
          <div className="flex flex-col gap-1">
            <h1 className="font-semibold text-2xl tracking-tight">{t.title}</h1>
            <p className="text-muted-foreground">{t.lead}</p>
          </div>
          <Segmented
            label={t.range}
            value={range}
            picks={RANGES.map((value) => ({ value, label: t.ranges[value] }))}
            onPick={pick}
          />
        </header>

        <ul aria-busy={loading} className="m-0 grid list-none grid-cols-2 gap-3 p-0 lg:grid-cols-4">
          {stats.map(([value, delta], i) => (
            <li key={t.stats[i]} className="flex min-w-0 flex-col gap-2 rounded-panel bg-panel p-4">
              <span className="truncate pl-1 text-muted-foreground">{t.stats[i]}</span>
              {loading ? (
                <span className={`my-1.5 ml-1 h-7 w-20 ${PENDING_BLOCK}`} />
              ) : (
                <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 pl-1">
                  <span className="font-semibold text-4xl tabular-nums tracking-tight">{value}</span>
                  <Chip tone={delta >= 0 ? "success" : "danger"}>
                    {delta >= 0 ? "+" : "−"}
                    {Math.abs(delta)}%
                  </Chip>
                </span>
              )}
            </li>
          ))}
        </ul>

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <Panel title={t.started} aside={<span className="text-meta text-muted-foreground">{t.ranges[range]}</span>}>
            {loading ? (
              <div className={`h-52 ${PENDING_BLOCK}`} />
            ) : (
              <ol aria-label={t.started} className="m-0 flex h-52 list-none items-end gap-2 p-0 px-1">
                {bars.map((value, i) => (
                  <li key={t.bars[range][i]} title={t.barTitle(t.bars[range][i] ?? "", value)} className="group flex h-full min-w-0 flex-1 flex-col justify-end gap-2">
                    <span className="text-center font-mono text-meta text-subtle-foreground tabular-nums opacity-0 transition-opacity duration-120 group-hover:opacity-100 motion-reduce:transition-none">
                      {value}
                    </span>
                    <span className="flex min-h-0 flex-1 items-end">
                      <span
                        style={{ height: `${(value / top) * 100}%` }}
                        className={`min-h-1 w-full rounded-item transition-colors duration-120 motion-safe:animate-rise-in motion-reduce:transition-none ${value === top ? "bg-primary" : "bg-control group-hover:bg-selected"}`}
                      />
                    </span>
                    <span className="truncate text-center text-meta text-muted-foreground">{t.bars[range][i]}</span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          <Panel
            title={t.running}
            aside={
              running.length > 0 && (
                <Button
                  size="sm"
                  onClick={() => {
                    setRunning([])
                    showToast({
                      id: "stop",
                      tone: "warning",
                      text: t.stopped,
                      action: { label: c.undo, run: () => setRunning(RUNNING) },
                    })
                  }}
                >
                  {t.stopAll}
                </Button>
              )
            }
          >
            {running.length === 0 ? (
              <div className="grid flex-1 place-items-center gap-3 py-8 text-center">
                <p className="text-muted-foreground">{t.noneRunning}</p>
                <Button onClick={() => setRunning(RUNNING)}>{t.startAgain}</Button>
              </div>
            ) : (
              <ul className="-mx-1 m-0 flex list-none flex-col gap-0.5 p-0">
                {running.map(([branch, state], i) => (
                  <li key={branch} className="flex min-h-13 items-center gap-3 rounded-item px-2 py-2 w-narrow:flex-wrap">
                    <StatusDots look="working" />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate font-medium">{t.runningTitles[i]}</span>
                      <span className="truncate font-mono text-meta text-muted-foreground">{branch}</span>
                    </span>
                    <AgentStatus state={state} className="flex-none" />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <Panel title={t.recent}>
          {loading ? (
            <Pending rows={5} className="px-1" label={all.loading} />
          ) : (
            <ul className="m-0 flex list-none flex-col p-0 px-1">
              {t.activity.map(([text, when], i) => (
                <li key={text} className="flex items-center justify-between gap-4">
                  <ChatRow lead={i === FAILED ? "failed" : "ok"} className={`min-w-0 ${i === FAILED ? "text-destructive" : ""}`}>
                    <span className="truncate">{text}</span>
                  </ChatRow>
                  <span className="flex-none text-meta text-subtle-foreground tabular-nums">{when}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  )
}
