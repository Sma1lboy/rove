import type { ReactNode } from "react"
import { cn } from "./cn.ts"

export const EASE_COLORS =
  "transition-[color,background-color,border-color,scale] duration-120 ease-out motion-reduce:transition-none"

export function Fold({ open, className, children }: { open: boolean; className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        "grid transition-[grid-template-rows,opacity] duration-180 ease-snap motion-reduce:transition-none",
        open ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0",
        className,
      )}
      inert={!open}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  )
}

export function Swap({
  on,
  className,
  children,
}: { on: string | number | boolean; className?: string; children: ReactNode }) {
  return (
    <span key={String(on)} className={cn("animate-blur-in motion-reduce:animate-none", className)}>
      {children}
    </span>
  )
}
