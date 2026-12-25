import type { ReactNode } from "react"
import { cn } from "./cn"

const TONE = {
  primary: "text-primary",
  muted: "text-subtle-foreground",
  danger: "text-destructive",
  warning: "text-warning",
  info: "text-info",
  success: "text-success",
} as const
const FILL = {
  primary: "bg-primary/12",
  muted: "bg-foreground/5",
  danger: "bg-destructive/12",
  warning: "bg-warning/14",
  info: "bg-info/12",
  success: "bg-success/12",
} as const
const PILL =
  "inline-block max-w-full truncate rounded-control px-2 align-middle leading-5 font-medium transition-[color,background-color] duration-120 ease-out motion-reduce:transition-none"

export type ChipTone = keyof typeof TONE

export function Chip({
  tone,
  plain,
  className,
  children,
}: {
  tone?: ChipTone
  plain?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <span
      className={cn(
        "flex-none font-sans text-meta tabular-nums",
        !plain && `${PILL} ${tone ? FILL[tone] : "bg-foreground/8"}`,
        tone && TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}
