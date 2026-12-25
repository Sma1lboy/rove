import type { ReactNode } from "react"
import { cn } from "../cn"

const TONE = {
  muted: { dot: "bg-border-strong", plate: "bg-control text-muted-foreground" },
  primary: {
    dot: "bg-primary",
    plate:
      "bg-[color-mix(in_oklab,var(--primary)_12%,var(--panel))] text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))]",
  },
  success: {
    dot: "bg-success",
    plate:
      "bg-[color-mix(in_oklab,var(--success)_12%,var(--panel))] text-[color-mix(in_oklab,var(--success)_85%,var(--foreground))]",
  },
  warning: {
    dot: "bg-warning",
    plate:
      "bg-[color-mix(in_oklab,var(--warning)_14%,var(--panel))] text-[color-mix(in_oklab,var(--warning)_85%,var(--foreground))]",
  },
  danger: {
    dot: "bg-destructive",
    plate:
      "bg-[color-mix(in_oklab,var(--destructive)_12%,var(--panel))] text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))]",
  },
} as const

export type TimelineTone = keyof typeof TONE

export function Timeline({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <ol
      aria-label={label}
      className={cn("m-0 flex w-full min-w-0 list-none flex-col p-0 font-sans text-body", className)}
    >
      {children}
    </ol>
  )
}

export function TimelineItem({
  tone = "muted",
  icon,
  live,
  title,
  time,
  children,
}: {
  tone?: TimelineTone
  icon?: ReactNode
  live?: boolean
  title: ReactNode
  time?: ReactNode
  children?: ReactNode
}) {
  return (
    <li className="group/step grid min-w-0 grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2.5">
      <span aria-hidden="true" className="flex flex-col items-center">
        <span className="grid size-6 flex-none place-items-center">
          {icon ? (
            <span className={cn("grid size-6 place-items-center rounded-control [&>svg]:size-3.5", TONE[tone].plate)}>
              {icon}
            </span>
          ) : (
            <span
              className={cn(
                "relative size-2 rounded-control",
                TONE[tone].dot,
                live &&
                  "after:absolute after:inset-0 after:rounded-[inherit] after:bg-inherit motion-safe:after:animate-ping",
              )}
            />
          )}
        </span>
        <span className={cn("w-(--hairline) flex-1 bg-border group-last/step:hidden", icon ? "my-1" : "-my-1.5")} />
      </span>
      <div className="flex min-w-0 flex-col gap-1 pb-5 group-last/step:pb-0">
        <div className="flex min-h-6 min-w-0 flex-wrap items-baseline gap-x-3 pt-[0.1875rem]">
          <span className="min-w-0 flex-1 font-medium wrap-anywhere text-foreground">{title}</span>
          {time && <span className="flex-none text-meta text-subtle-foreground tabular-nums">{time}</span>}
        </div>
        {children && <div className="min-w-0 leading-body wrap-anywhere text-muted-foreground">{children}</div>}
      </div>
    </li>
  )
}
