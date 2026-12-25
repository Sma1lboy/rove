import type { ReactNode } from "react"
import { cn } from "../cn"
import { Mark } from "../glyph"
import { Icon, type IconName } from "../icon"
import { iconButton } from "../recipes"
import { Segmented } from "../segmented"
import { AI_FOCUS, AI_NESTED } from "./copy-button"
import { TOOL_RUNNING } from "./tool-call"

export interface ArtifactView {
  readonly value: string
  readonly label: string
}

export function Artifact({
  title,
  titleTip,
  meta,
  icon = "file",
  streaming = false,
  views,
  view,
  onView,
  viewsLabel = "View",
  actions,
  onClose,
  closeLabel = "Close",
  footer,
  className,
  children,
}: {
  title: ReactNode
  titleTip?: string
  meta?: ReactNode
  icon?: IconName
  streaming?: boolean
  views?: readonly ArtifactView[]
  view?: string
  onView?: (view: string) => void
  viewsLabel?: string
  actions?: ReactNode
  onClose?: () => void
  closeLabel?: string
  footer?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section
      className={cn(
        AI_NESTED,
        "@container/artifact flex min-h-0 min-w-0 flex-col overflow-hidden rounded-panel bg-panel font-sans text-body text-foreground outline-hairline outline-border/60",
        className,
      )}
      data-artifact={streaming ? "live" : "done"}
    >
      <header className="flex min-h-12 min-w-0 flex-none items-center gap-2 py-2 pr-2 pl-4">
        <Icon name={icon} className="flex-none text-subtle-foreground" />
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span
            className={cn("min-w-0 truncate font-semibold", streaming && TOOL_RUNNING)}
            data-tip={titleTip ?? (typeof title === "string" ? title : undefined)}
            data-tip-cut=""
          >
            {title}
          </span>
          {meta && (
            <span className="flex-none text-meta text-subtle-foreground tabular-nums @max-[24rem]/artifact:hidden">
              {meta}
            </span>
          )}
        </span>
        {views && view !== undefined && onView && (
          <Segmented label={viewsLabel} value={view} picks={views} onPick={onView} />
        )}
        {actions && <span className="flex flex-none items-center gap-0.5">{actions}</span>}
        {onClose && (
          <button
            type="button"
            title={closeLabel}
            aria-label={closeLabel}
            className={cn(iconButton(), AI_FOCUS)}
            onClick={onClose}
          >
            <Mark is="x" />
          </button>
        )}
      </header>
      <div
        key={view}
        className="min-h-0 min-w-0 flex-1 overflow-auto scrollbar-thin px-2 pb-2 motion-safe:animate-fade-in"
      >
        {children}
      </div>
      {footer && (
        <footer className="flex min-w-0 flex-none flex-wrap items-center gap-2 px-4 pt-1 pb-3 text-meta text-muted-foreground">
          {footer}
        </footer>
      )}
    </section>
  )
}
