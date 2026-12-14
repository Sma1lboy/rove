import { IconPlus, type Icon as TablerIcon } from "@tabler/icons-react"
import type { ReactNode } from "react"
import { cn } from "./cn"

export const navRowClass = (active: boolean): string =>
  `flex min-h-[var(--rail-row,2rem)] items-center rounded-sm px-2 py-0.5 text-left touch:min-h-10 narrow:min-h-13 narrow:text-(length:--fs-title) ${active ? "bg-selected text-foreground" : "text-muted-foreground hover:bg-accent"}`

export const NAV_ROW_ICON = "mr-2 size-4 flex-none"

export function NavRow({
  active = false,
  onSelect,
  plus = false,
  icon: RowIcon,
  className,
  children,
}: {
  active?: boolean
  onSelect: () => void
  plus?: boolean
  icon?: TablerIcon
  className?: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className={cn(navRowClass(active), className)}
      aria-current={active ? "page" : undefined}
      onClick={onSelect}
    >
      {RowIcon ? <RowIcon className={NAV_ROW_ICON} aria-hidden="true" /> : null}
      {children}
      {plus ? (
        <span className="ml-auto -mr-[4.5px] grid size-5 flex-none place-items-center text-primary" aria-hidden="true">
          <IconPlus className="size-3.5" stroke={2.25} aria-hidden="true" />
        </span>
      ) : null}
    </button>
  )
}
