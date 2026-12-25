import { type ReactNode, useEffect, useRef } from "react"
import { cn } from "../cn"
import { reducedMotion } from "../motion"

const TONE = {
  primary: { fill: "bg-primary", stroke: "stroke-primary" },
  success: { fill: "bg-success", stroke: "stroke-success" },
  warning: { fill: "bg-warning", stroke: "stroke-warning" },
  danger: { fill: "bg-destructive", stroke: "stroke-destructive" },
  ink: { fill: "bg-foreground", stroke: "stroke-foreground" },
} as const
const HEIGHT = { sm: "h-1", md: "h-1.5", lg: "h-2.5" } as const

export type ProgressTone = keyof typeof TONE

const share = (value: number, max: number): number => Math.min(1, Math.max(0, max > 0 ? value / max : 0))

export function Progress({
  value,
  max = 100,
  label,
  caption,
  hint,
  tone = "primary",
  size = "md",
  className,
}: {
  value?: number
  max?: number
  label: string
  caption?: boolean
  hint?: ReactNode
  tone?: ProgressTone
  size?: keyof typeof HEIGHT
  className?: string
}) {
  const fill = useRef<HTMLSpanElement>(null)
  const waiting = value === undefined
  useEffect(() => {
    if (!waiting || !fill.current || reducedMotion()) return
    const run = fill.current.animate([{ translate: "-100% 0" }, { translate: "250% 0" }], {
      duration: 1400,
      iterations: Number.POSITIVE_INFINITY,
      easing: "cubic-bezier(0.4, 0, 0.2, 1)",
    })
    return () => run.cancel()
  }, [waiting])
  const part = waiting ? 0 : share(value, max)
  return (
    <div className={cn("flex w-full min-w-0 flex-col gap-1.5 font-sans text-meta", className)}>
      {caption && (
        <div className="flex min-w-0 items-baseline justify-between gap-3">
          <span className="min-w-0 truncate font-medium text-foreground">{label}</span>
          <span className="flex-none text-muted-foreground tabular-nums">{hint ?? (waiting ? "" : `${Math.round(part * 100)}%`)}</span>
        </div>
      )}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={waiting ? undefined : Math.min(max, Math.max(0, value))}
        className={cn("relative w-full overflow-hidden rounded-control bg-control", HEIGHT[size])}
      >
        <span
          ref={fill}
          style={waiting ? undefined : { width: `${part * 100}%` }}
          className={cn(
            "block h-full rounded-control transition-[width,background-color] duration-300 ease-snap motion-reduce:transition-none",
            TONE[tone].fill,
            waiting && "w-2/5 motion-reduce:w-full motion-reduce:opacity-40",
          )}
        />
      </div>
    </div>
  )
}

export function ProgressRing({
  value,
  max = 100,
  label,
  size = 40,
  stroke = 4,
  tone = "primary",
  className,
  children,
}: {
  value?: number
  max?: number
  label: string
  size?: number
  stroke?: number
  tone?: ProgressTone
  className?: string
  children?: ReactNode
}) {
  const waiting = value === undefined
  const r = (size - stroke) / 2
  const round = 2 * Math.PI * r
  const part = waiting ? 0.25 : share(value, max)
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={waiting ? undefined : Math.min(max, Math.max(0, value))}
      style={{ width: size, height: size }}
      className={cn("relative inline-grid flex-none place-items-center align-middle", className)}
    >
      <svg
        viewBox={`0 0 ${size} ${size}`}
        fill="none"
        aria-hidden="true"
        className={cn(
          "absolute inset-0 size-full -rotate-90",
          waiting && "motion-safe:animate-spin motion-safe:[animation-duration:900ms]",
        )}
      >
        <circle cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} className="stroke-control" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={round}
          strokeDashoffset={round * (1 - part)}
          className={cn(
            "transition-[stroke-dashoffset,stroke,opacity] duration-300 ease-snap motion-reduce:transition-none",
            TONE[tone].stroke,
            !waiting && part === 0 && "opacity-0",
          )}
        />
      </svg>
      {children && (
        <span className="relative font-sans text-meta leading-none font-semibold text-foreground tabular-nums">
          {children}
        </span>
      )}
    </span>
  )
}
