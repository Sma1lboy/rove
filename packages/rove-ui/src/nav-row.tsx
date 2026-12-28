import type { MouseEvent, ReactNode } from "react"
import { cn } from "./cn"
import { Icon, type IconName } from "./icon"

export const navRowClass = (active: boolean): string =>
  `flex min-h-[var(--rail-row,2rem)] cursor-pointer items-center rounded-item px-2 py-0 text-left transition-[color,background-color] duration-120 ease-out motion-reduce:transition-none focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ring touch:min-h-10 narrow:min-h-13 narrow:text-(length:--fs-title) ${active ? "bg-selected text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`

export const NAV_ROW_ICON = "mr-2 size-4 flex-none"

export function NavRow({
  active = false,
  onSelect,
  onContextMenu,
  plus = false,
  icon,
  mark,
  className,
  children,
}: {
  active?: boolean
  onSelect: () => void
  onContextMenu?: (e: MouseEvent) => void
  plus?: boolean
  icon?: IconName
  mark?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className={cn(navRowClass(active), className)}
      aria-current={active ? "page" : undefined}
      onClick={onSelect}
      onContextMenu={onContextMenu}
    >
      {mark ? (
        <span className={cn(NAV_ROW_ICON, "grid place-items-center")}>{mark}</span>
      ) : icon ? (
        <Icon name={icon} size="md" className="mr-2" />
      ) : null}
      {typeof children === "string" ? (
        <span className="min-w-0 truncate" data-tip={children} data-tip-cut="">
          {children}
        </span>
      ) : (
        children
      )}
      {plus ? (
        <span className="ml-auto -mr-1 grid size-5 flex-none place-items-center text-primary" aria-hidden="true">
          <Icon name="add" />
        </span>
      ) : null}
    </button>
  )
}
