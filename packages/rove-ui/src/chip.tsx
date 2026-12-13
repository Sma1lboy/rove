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

export type ChipTone = keyof typeof TONE

export function Chip({ tone, className, children }: { tone?: ChipTone; className?: string; children: ReactNode }) {
  return <span className={cn("flex-none font-mono text-meta", tone && TONE[tone], className)}>{children}</span>
}
