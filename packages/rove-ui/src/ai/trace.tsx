import { type ReactNode, useEffect, useState } from "react"
import { cn } from "../cn"
import { AI_FOCUS, AI_TINT } from "./copy-button"
import { clock } from "./elapsed"

export type TraceTone = keyof typeof FILL
export interface TraceSpan {
  readonly id: string
  readonly name: string
  readonly start: number
  readonly duration: number
  readonly depth?: number
  readonly tone?: TraceTone
  readonly state?: "ok" | "error" | "running"
  readonly meta?: string
  readonly note?: string
}

const FILL = {
  primary: "bg-primary",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  quiet: "bg-border-strong",
} as const
const TICKS = [0, 0.25, 0.5, 0.75, 1] as const
const NAMES = "w-44 flex-none @max-[30rem]/trace:w-28"
const LANE = "relative block min-w-0 flex-1"
const END =
  "flex w-28 flex-none items-baseline justify-end gap-2 text-meta whitespace-nowrap tabular-nums group-data-bare/trace:w-14 @max-[30rem]/trace:w-12!"
const ROW_FRAME =
  "group/span -mx-2 flex min-h-8 min-w-0 items-center gap-3 rounded-item border-none px-2 text-left font-sans text-body transition-colors duration-120 ease-out motion-reduce:transition-none touch:min-h-11"
const ROW_STILL = "bg-transparent text-muted-foreground"
const ROW_PICK = `w-[calc(100%+1rem)] cursor-pointer bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground aria-pressed:bg-selected aria-pressed:text-foreground ${AI_FOCUS} focus-visible:-outline-offset-1!`
const STAGGER_MS = 28

const percent = (share: number) => `${Math.min(100, Math.max(0, share * 100))}%`

function Bar({ span, total, order, drawn }: { span: TraceSpan; total: number; order: number; drawn: boolean }) {
  const from = total ? span.start / total : 0
  const to = total ? (span.start + span.duration) / total : 0
  return (
    <span className={cn(LANE, "h-8 touch:h-11")}>
      <span className="absolute inset-x-0 top-1/2 h-2.5 -translate-y-1/2 rounded-full bg-control" />
      <span
        className="absolute top-1/2 h-2.5 min-w-1 -translate-y-1/2"
        style={{ left: percent(from), width: percent(Math.min(1, to) - Math.min(1, Math.max(0, from))) }}
      >
        <span
          className={cn(
            "block size-full origin-left rounded-full transition-[scale] duration-300 ease-snap motion-reduce:transition-none",
            span.state === "error" ? "bg-destructive" : FILL[span.tone ?? "quiet"],
            span.state === "running" && "motion-safe:animate-mark-pulse",
          )}
          style={{ scale: drawn ? "1 1" : "0 1", transitionDelay: `${order * STAGGER_MS}ms` }}
        />
      </span>
    </span>
  )
}

function Cells({
  span,
  total,
  order,
  drawn,
  state,
}: {
  span: TraceSpan
  total: number
  order: number
  drawn: boolean
  state?: string
}) {
  const failed = span.state === "error"
  return (
    <>
      <span
        className={cn(NAMES, "flex min-w-0 items-center gap-2")}
        style={{ paddingLeft: `${(span.depth ?? 0) * 12}px` }}
      >
        <i
          className={cn(
            "block size-1.5 flex-none rounded-full",
            failed ? "bg-destructive" : FILL[span.tone ?? "quiet"],
          )}
        />
        <span
          className={cn(
            "min-w-0 truncate",
            !span.depth && "font-medium",
            failed ? AI_TINT.danger : !span.depth && "text-foreground",
          )}
          data-tip={span.note ? `${span.name} · ${span.note}` : span.name}
          data-tip-cut={span.note ? undefined : ""}
        >
          {span.name}
        </span>
        {state && <span className="sr-only">{state}</span>}
      </span>
      <Bar span={span} total={total} order={order} drawn={drawn} />
      <span className={END}>
        {span.meta && (
          <span className="min-w-0 truncate text-subtle-foreground @max-[30rem]/trace:hidden">{span.meta}</span>
        )}
        <span className={cn("flex-none font-medium", failed ? AI_TINT.danger : "text-foreground")}>
          {clock(span.duration)}
        </span>
      </span>
    </>
  )
}

export function Trace({
  spans,
  total: held,
  now,
  title = "Trace",
  summary,
  selected,
  onSelect,
  legend,
  spanLabel = (span) => `${span.name}, starts at ${clock(span.start)}, takes ${clock(span.duration)}`,
  stateLabel = { error: "failed", running: "still running" },
  rangeLabel = (span) => `${clock(span.start)} to ${clock(span.start + span.duration)}`,
  emptyLabel = "Nothing ran yet",
  className,
}: {
  spans: readonly TraceSpan[]
  total?: number
  now?: number
  title?: ReactNode
  summary?: ReactNode
  selected?: string
  onSelect?: (id: string) => void
  legend?: readonly { readonly tone: TraceTone; readonly label: string }[]
  spanLabel?: (span: TraceSpan) => string
  stateLabel?: { readonly error: string; readonly running: string }
  rangeLabel?: (span: TraceSpan) => string
  emptyLabel?: string
  className?: string
}) {
  const [drawn, setDrawn] = useState(false)
  useEffect(() => setDrawn(true), [])
  const total = held ?? spans.reduce((most, span) => Math.max(most, span.start + span.duration), 0)
  const picked = spans.find((span) => span.id === selected)
  const stateOf = (span: TraceSpan) =>
    span.state === "error" || span.state === "running" ? stateLabel[span.state] : undefined
  return (
    <section
      className={cn("group/trace @container/trace flex min-w-0 flex-col font-sans text-body", className)}
      data-trace=""
      data-bare={spans.some((span) => span.meta) ? undefined : ""}
    >
      <div className="flex min-w-0 items-baseline gap-3 pb-2">
        <span className="min-w-0 truncate font-semibold text-foreground">{title}</span>
        {summary && <span className="ml-auto min-w-0 truncate text-meta text-subtle-foreground">{summary}</span>}
      </div>
      {spans.length === 0 ? (
        <p className="m-0 py-2 text-subtle-foreground">{emptyLabel}</p>
      ) : (
        <>
          <div className="flex min-w-0 items-center gap-3 pb-1 text-meta text-subtle-foreground" aria-hidden="true">
            <span className={NAMES} />
            <span className={cn(LANE, "h-4 tabular-nums")}>
              {TICKS.map((tick) => (
                <span
                  key={tick}
                  className={cn(
                    "absolute top-0",
                    tick === 0 ? "left-0" : tick === 1 ? "right-0" : "-translate-x-1/2",
                    tick !== 0 && tick !== 0.5 && tick !== 1 && "@max-[38rem]/trace:hidden",
                  )}
                  style={tick === 0 || tick === 1 ? undefined : { left: percent(tick) }}
                >
                  {tick === 0 ? "0" : clock(total * tick)}
                </span>
              ))}
            </span>
            <span className={END} />
          </div>
          <div className="relative min-w-0">
            <div className="pointer-events-none absolute inset-0 flex gap-3" aria-hidden="true">
              <span className={NAMES} />
              <span className={LANE}>
                {TICKS.map((tick) => (
                  <i
                    key={tick}
                    className="absolute inset-y-0 border-0 border-l-hairline border-solid border-border/70"
                    style={{ left: percent(tick) }}
                  />
                ))}
                {now !== undefined && total > 0 && (
                  <i
                    className="absolute inset-y-0 z-1 border-0 border-l-hairline border-solid border-primary transition-[left] duration-120 ease-linear motion-reduce:transition-none"
                    style={{ left: percent(now / total) }}
                  />
                )}
              </span>
              <span className={END} />
            </div>
            <ul className="relative m-0 flex list-none flex-col p-0">
              {spans.map((span, i) => (
                <li key={span.id} data-span={span.state ?? "ok"}>
                  {onSelect ? (
                    <button
                      type="button"
                      className={cn(ROW_FRAME, ROW_PICK)}
                      aria-pressed={selected === span.id}
                      aria-label={[spanLabel(span), stateOf(span), span.meta].filter(Boolean).join(", ")}
                      onClick={() => onSelect(span.id)}
                    >
                      <Cells span={span} total={total} order={i} drawn={drawn} />
                    </button>
                  ) : (
                    <div className={cn(ROW_FRAME, ROW_STILL)}>
                      <Cells span={span} total={total} order={i} drawn={drawn} state={stateOf(span)} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
      {picked && (
        <output
          key={picked.id}
          className="mt-2 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 rounded-item bg-control px-3 py-2 text-meta motion-safe:animate-fade-in"
        >
          <span className="min-w-0 font-medium text-foreground wrap-anywhere">{picked.name}</span>
          <span className="min-w-0 grow basis-40 text-muted-foreground wrap-anywhere">{picked.note}</span>
          <span className="flex-none text-subtle-foreground tabular-nums">{rangeLabel(picked)}</span>
        </output>
      )}
      {legend && legend.length > 0 && (
        <div className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 pt-2 text-meta text-muted-foreground">
          {legend.map((item) => (
            <span key={item.label} className="flex items-center gap-2">
              <i className={cn("block size-2 flex-none rounded-full", FILL[item.tone])} />
              {item.label}
            </span>
          ))}
        </div>
      )}
    </section>
  )
}
