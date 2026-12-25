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
const ROW =
  "group/span -mx-2 flex min-h-8 min-w-0 items-center gap-3 rounded-item border-none bg-transparent px-2 text-left font-sans text-body text-muted-foreground transition-colors duration-120 ease-out motion-reduce:transition-none touch:min-h-11"
const PICKABLE = `w-[calc(100%+1rem)] cursor-pointer hover:bg-accent hover:text-foreground aria-pressed:bg-selected aria-pressed:text-foreground ${AI_FOCUS} focus-visible:-outline-offset-1`
const END_FLIP = 0.8
const STAGGER_MS = 28

const percent = (share: number) => `${Math.min(100, Math.max(0, share * 100))}%`

function Bar({ span, total, order, drawn }: { span: TraceSpan; total: number; order: number; drawn: boolean }) {
  const from = total ? span.start / total : 0
  const to = total ? (span.start + span.duration) / total : 0
  const flip = to > END_FLIP
  const failed = span.state === "error"
  return (
    <span className="relative block h-8 min-w-0 flex-1 touch:h-11">
      <span
        className="absolute top-1/2 h-2.5 min-w-1 -translate-y-1/2"
        style={{ left: percent(from), width: percent(to - from) }}
      >
        <span
          className={cn(
            "block size-full origin-left rounded-full transition-[scale] duration-300 ease-snap motion-reduce:transition-none",
            failed ? "bg-destructive" : FILL[span.tone ?? "quiet"],
            span.state === "running" && "motion-safe:animate-mark-pulse",
          )}
          style={{ scale: drawn ? "1 1" : "0 1", transitionDelay: `${order * STAGGER_MS}ms` }}
        />
      </span>
      <span
        className={cn(
          "absolute top-1/2 -translate-y-1/2 font-sans text-meta whitespace-nowrap tabular-nums transition-colors duration-120 ease-out group-hover/span:text-foreground motion-reduce:transition-none",
          failed ? AI_TINT.danger : "text-subtle-foreground",
        )}
        style={flip ? { right: `calc(${percent(1 - from)} + 6px)` } : { left: `calc(${percent(to)} + 6px)` }}
      >
        {clock(span.duration)}
      </span>
    </span>
  )
}

export function Trace({
  spans,
  total: held,
  now,
  title = "Trace",
  selected,
  onSelect,
  legend,
  spanLabel = (span) => `${span.name}, starts at ${clock(span.start)}, takes ${clock(span.duration)}`,
  emptyLabel = "Nothing ran yet",
  className,
}: {
  spans: readonly TraceSpan[]
  total?: number
  now?: number
  title?: ReactNode
  selected?: string
  onSelect?: (id: string) => void
  legend?: readonly { readonly tone: TraceTone; readonly label: string }[]
  spanLabel?: (span: TraceSpan) => string
  emptyLabel?: string
  className?: string
}) {
  const [drawn, setDrawn] = useState(false)
  useEffect(() => setDrawn(true), [])
  const total = held ?? spans.reduce((most, span) => Math.max(most, span.start + span.duration), 0)
  return (
    <section className={cn("@container/trace flex min-w-0 flex-col font-sans text-body", className)} data-trace="">
      <div className="flex min-w-0 items-center gap-3 pb-1">
        <span className={cn(NAMES, "flex min-w-0 items-baseline gap-2")}>
          <span className="min-w-0 truncate font-semibold text-foreground">{title}</span>
          <span className="flex-none text-meta text-subtle-foreground tabular-nums">{clock(total)}</span>
        </span>
        <span
          className="relative block h-4 min-w-0 flex-1 text-meta text-subtle-foreground tabular-nums"
          aria-hidden="true"
        >
          <span className="absolute left-0">0s</span>
          <span className="absolute left-1/2 -translate-x-1/2">{clock(total / 2)}</span>
          <span className="absolute right-0">{clock(total)}</span>
        </span>
      </div>
      {spans.length === 0 ? (
        <p className="m-0 py-2 text-subtle-foreground">{emptyLabel}</p>
      ) : (
        <div className="relative min-w-0">
          <div className="pointer-events-none absolute inset-0 flex gap-3" aria-hidden="true">
            <span className={NAMES} />
            <span className="relative block min-w-0 flex-1">
              {TICKS.map((tick) => (
                <i
                  key={tick}
                  className="absolute inset-y-0 border-0 border-l-hairline border-solid border-border/70"
                  style={{ left: percent(tick) }}
                />
              ))}
              {now !== undefined && total > 0 && (
                <i
                  className="absolute inset-y-0 border-0 border-l-hairline border-solid border-primary transition-[left] duration-120 ease-linear motion-reduce:transition-none"
                  style={{ left: percent(now / total) }}
                />
              )}
            </span>
          </div>
          <ul className="relative m-0 flex list-none flex-col p-0">
            {spans.map((span, i) => {
              const cells = (
                <>
                  <span
                    className={cn(NAMES, "flex min-w-0 items-center gap-2")}
                    style={{ paddingLeft: `${(span.depth ?? 0) * 12}px` }}
                  >
                    <i
                      className={cn(
                        "block size-1.5 flex-none rounded-full",
                        span.state === "error" ? "bg-destructive" : FILL[span.tone ?? "quiet"],
                      )}
                    />
                    <span
                      className={cn(
                        "min-w-0 truncate",
                        span.depth ? "" : "font-medium text-foreground",
                        span.state === "error" && AI_TINT.danger,
                      )}
                      data-tip={span.note ? `${span.name} · ${span.note}` : span.name}
                      data-tip-cut={span.note ? undefined : ""}
                    >
                      {span.name}
                    </span>
                  </span>
                  <Bar span={span} total={total} order={i} drawn={drawn} />
                </>
              )
              return (
                <li key={span.id} data-span={span.state ?? "ok"}>
                  {onSelect ? (
                    <button
                      type="button"
                      className={cn(ROW, PICKABLE)}
                      aria-pressed={selected === span.id}
                      aria-label={spanLabel(span)}
                      onClick={() => onSelect(span.id)}
                    >
                      {cells}
                    </button>
                  ) : (
                    <div className={ROW}>{cells}</div>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {legend && legend.length > 0 && (
        <div className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 pt-2 text-meta text-muted-foreground">
          {legend.map((item) => (
            <span key={item.label} className="flex items-center gap-1">
              <i className={cn("block size-2 flex-none rounded-full", FILL[item.tone])} />
              {item.label}
            </span>
          ))}
        </div>
      )}
    </section>
  )
}
