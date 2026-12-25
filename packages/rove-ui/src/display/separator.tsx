import type { ReactNode } from "react"
import { cn } from "../cn"

const LINE = "flex-none bg-border/60"

export function Separator({
  vertical,
  className,
  children,
}: {
  vertical?: boolean
  className?: string
  children?: ReactNode
}) {
  if (children !== undefined && !vertical)
    return (
      <div
        role="separator"
        className={cn(
          "flex w-full min-w-0 items-center gap-3 font-sans text-meta font-medium text-subtle-foreground before:h-(--hairline) before:min-w-4 before:flex-1 before:bg-border/60 after:h-(--hairline) after:min-w-4 after:flex-1 after:bg-border/60",
          className,
        )}
      >
        <span className="min-w-0 truncate">{children}</span>
      </div>
    )
  return (
    <div
      role="separator"
      aria-orientation={vertical ? "vertical" : undefined}
      className={cn(LINE, vertical ? "min-h-4 w-(--hairline) self-stretch" : "h-(--hairline) w-full", className)}
    />
  )
}
