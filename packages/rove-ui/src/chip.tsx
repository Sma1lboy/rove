import type { ReactNode } from "react"
import { cn } from "./cn"

const TONE = {
  primary: "text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))]",
  muted: "text-[color-mix(in_oklab,var(--subtle-foreground)_75%,var(--foreground))]",
  danger: "text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))]",
  warning: "text-[color-mix(in_oklab,var(--warning)_85%,var(--foreground))]",
  info: "text-[color-mix(in_oklab,var(--info)_85%,var(--foreground))]",
  success: "text-[color-mix(in_oklab,var(--success)_85%,var(--foreground))]",
} as const
const FILL = {
  primary: "bg-[color-mix(in_oklab,var(--primary)_12%,var(--panel))]",
  muted: "bg-foreground/5",
  danger: "bg-[color-mix(in_oklab,var(--destructive)_12%,var(--panel))]",
  warning: "bg-[color-mix(in_oklab,var(--warning)_14%,var(--panel))]",
  info: "bg-[color-mix(in_oklab,var(--info)_12%,var(--panel))]",
  success: "bg-[color-mix(in_oklab,var(--success)_12%,var(--panel))]",
} as const
const PILL =
  "inline-block max-w-full truncate rounded-control px-2 align-middle leading-5 font-medium transition-[color,background-color] duration-120 ease-out motion-reduce:transition-none"

export type ChipTone = keyof typeof TONE

export const chipTint = (tone: ChipTone): string => `${FILL[tone]} ${TONE[tone]}`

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
        !plain &&
          `${PILL} ${tone ? FILL[tone] : "bg-foreground/8 text-[color-mix(in_oklab,currentColor_85%,var(--foreground))]"}`,
        tone && TONE[tone],
        className,
      )}
      data-tip={typeof children === "string" ? children : undefined}
      data-tip-cut=""
    >
      {children}
    </span>
  )
}
