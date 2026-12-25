import type { ReactNode } from "react"
import { cn } from "../cn"

export function Separator({
  vertical,
  className,
  children,
  tip,
}: {
  vertical?: boolean
  className?: string
  children?: ReactNode
  tip?: string
}) {
  if (children !== undefined && !vertical)
    return (
      <div
        className={cn(
          "flex w-full min-w-0 items-center gap-3 font-sans text-meta font-medium text-subtle-foreground before:h-(--hairline) before:min-w-4 before:flex-1 before:bg-border/60 after:h-(--hairline) after:min-w-4 after:flex-1 after:bg-border/60",
          className,
        )}
      >
        <span
          className="min-w-0 truncate"
          data-tip={tip ?? (typeof children === "string" ? children : undefined)}
          data-tip-cut=""
        >
          {children}
        </span>
      </div>
    )
  return (
    <hr
      aria-orientation={vertical ? "vertical" : undefined}
      className={cn(
        "m-0 flex-none border-none bg-border/60",
        vertical ? "h-auto min-h-4 w-(--hairline) self-stretch" : "h-(--hairline) w-full",
        className,
      )}
    />
  )
}
