import type { ReactNode } from "react"
import { type ChipTone, chipTint } from "../chip"
import { cn } from "../cn"
import { Mark } from "../glyph"

const SOLID: Record<ChipTone, string> = {
  primary: "bg-primary text-primary-foreground",
  muted: "bg-foreground text-background",
  danger:
    "bg-[color-mix(in_oklab,var(--destructive)_30%,var(--panel))] font-semibold text-[color-mix(in_oklab,var(--destructive)_70%,var(--foreground))]",
  warning:
    "bg-[color-mix(in_oklab,var(--warning)_30%,var(--panel))] font-semibold text-[color-mix(in_oklab,var(--warning)_70%,var(--foreground))]",
  info: "bg-[color-mix(in_oklab,var(--info)_30%,var(--panel))] font-semibold text-[color-mix(in_oklab,var(--info)_70%,var(--foreground))]",
  success:
    "bg-[color-mix(in_oklab,var(--success)_30%,var(--panel))] font-semibold text-[color-mix(in_oklab,var(--success)_70%,var(--foreground))]",
}
const DOT: Record<ChipTone, string> = {
  primary: "bg-primary",
  muted: "bg-subtle-foreground",
  danger: "bg-destructive",
  warning: "bg-warning",
  info: "bg-info",
  success: "bg-success",
}
const SIZE = {
  sm: "h-5 gap-1 px-2",
  md: "h-6 gap-1.5 px-2.5",
} as const

export function Badge({
  tone = "muted",
  solid,
  dot,
  live,
  icon,
  size = "md",
  className,
  children,
  tip,
}: {
  tone?: ChipTone
  solid?: boolean
  dot?: boolean
  live?: boolean
  icon?: ReactNode
  size?: keyof typeof SIZE
  className?: string
  children: ReactNode
  tip?: string
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full flex-none items-center rounded-control align-middle font-sans text-meta leading-none font-medium whitespace-nowrap tabular-nums transition-[color,background-color] duration-120 ease-out motion-reduce:transition-none [&>svg]:size-3 [&>svg]:flex-none",
        SIZE[size],
        solid ? SOLID[tone] : chipTint(tone),
        className,
      )}
    >
      {(dot || live) && (
        <span
          aria-hidden="true"
          className={cn(
            "relative size-1.5 flex-none rounded-control",
            solid ? "bg-current" : DOT[tone],
            live &&
              "after:absolute after:inset-0 after:rounded-[inherit] after:bg-inherit motion-safe:after:animate-ping",
          )}
        />
      )}
      {icon ?? (tone === "danger" && !dot && !live ? <Mark is="alert" /> : null)}
      <span
        className="min-w-0 truncate"
        data-tip={tip ?? (typeof children === "string" ? children : undefined)}
        data-tip-cut=""
      >
        {children}
      </span>
    </span>
  )
}
