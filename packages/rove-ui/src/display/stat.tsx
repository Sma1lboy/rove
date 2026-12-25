import type { ReactNode } from "react"
import { type ChipTone, chipTint } from "../chip"
import { cn } from "../cn"
import { Icon } from "../icon"

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"] as const
const WINDOW =
  "inline-block h-[1lh] overflow-hidden align-bottom [mask-image:linear-gradient(to_bottom,transparent,#000_14%,#000_86%,transparent)]"
const REEL = "flex flex-col transition-transform duration-500 ease-arrive motion-reduce:transition-none"

export function RollingNumber({ value, className }: { value: string | number; className?: string }) {
  const text = String(value)
  const chars = [...text]
  return (
    <span className={cn("inline-flex tabular-nums", className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="inline-flex">
        {chars.map((char, i) => {
          const place = chars.length - i
          const digit = DIGITS.indexOf(char as (typeof DIGITS)[number])
          if (digit < 0)
            return (
              <span key={`${place}-${char}`} className="whitespace-pre motion-safe:animate-fade-in">
                {char}
              </span>
            )
          return (
            <span key={place} className={WINDOW}>
              <span
                className={REEL}
                style={{
                  transform: `translateY(-${digit * 10}%)`,
                  transitionDelay: `${Math.min(place - 1, 6) * 45}ms`,
                }}
              >
                {DIGITS.map((d) => (
                  <span key={d} className="h-[1lh]">
                    {d}
                  </span>
                ))}
              </span>
            </span>
          )
        })}
      </span>
    </span>
  )
}

export function Delta({
  value,
  good = "up",
  label,
}: {
  value: number
  good?: "up" | "down"
  label?: string
}) {
  const up = value > 0
  const tone: ChipTone = value === 0 ? "muted" : up === (good === "up") ? "success" : "danger"
  const text = `${Math.abs(value)}%`
  return (
    <span
      className={cn(
        "inline-flex h-5 flex-none items-center gap-0.5 rounded-control pr-2 pl-1.5 font-sans text-meta leading-none font-medium tabular-nums transition-[color,background-color] duration-180 ease-out motion-reduce:transition-none",
        chipTint(tone),
      )}
    >
      <span className="sr-only">{label ?? (value === 0 ? "no change" : up ? "up" : "down")}</span>
      {value !== 0 && (
        <Icon
          name="arrow-up"
          size="xs"
          className={cn(
            "transition-[rotate] duration-180 ease-snap motion-reduce:transition-none",
            !up && "rotate-180",
          )}
        />
      )}
      <RollingNumber value={text} />
    </span>
  )
}

export function Sparkline({
  points,
  label,
  tone = "primary",
  className,
}: {
  points: readonly number[]
  label: string
  tone?: "primary" | "success" | "danger" | "ink"
  className?: string
}) {
  const low = Math.min(...points)
  const span = Math.max(...points) - low || 1
  const step = points.length > 1 ? 100 / (points.length - 1) : 100
  const line = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${(i * step).toFixed(2)} ${(28 - ((p - low) / span) * 24).toFixed(2)}`)
    .join(" ")
  const colour = {
    primary: "text-primary",
    success: "text-success",
    danger: "text-destructive",
    ink: "text-foreground",
  }[tone]
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 100 32"
      preserveAspectRatio="none"
      className={cn("block h-8 w-full overflow-visible", colour, className)}
    >
      <path
        d={`${line} L100 32 L0 32 Z`}
        fill="currentColor"
        fillOpacity="0.1"
        className="transition-[d] duration-300 ease-snap motion-reduce:transition-none"
      />
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        className="transition-[d] duration-300 ease-snap motion-reduce:transition-none"
      />
    </svg>
  )
}

export function Stat({
  label,
  value,
  unit,
  delta,
  good,
  hint,
  hintTip,
  icon,
  className,
  children,
}: {
  label: string
  value: string | number
  unit?: string
  delta?: number
  good?: "up" | "down"
  hint?: ReactNode
  hintTip?: string
  icon?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-2 font-sans", className)}>
      <div className="flex min-w-0 items-center gap-1.5 text-meta font-medium text-muted-foreground [&>svg]:flex-none">
        {icon}
        <span className="min-w-0 truncate" data-tip={label} data-tip-cut="">
          {label}
        </span>
      </div>
      <div className="flex min-w-0 flex-wrap items-end gap-x-2 gap-y-1">
        <span className="flex min-w-0 items-baseline gap-1 text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.02em] text-foreground">
          <RollingNumber value={value} />
          {unit && <span className="text-title font-medium tracking-normal text-muted-foreground">{unit}</span>}
        </span>
        {delta !== undefined && (
          <span className="mb-1.5 flex min-w-0 items-center gap-1.5">
            <Delta value={delta} good={good} />
            {hint && (
              <span
                className="min-w-0 truncate text-meta text-subtle-foreground"
                data-tip={hintTip ?? (typeof hint === "string" ? hint : undefined)}
                data-tip-cut=""
              >
                {hint}
              </span>
            )}
          </span>
        )}
      </div>
      {children}
    </div>
  )
}
