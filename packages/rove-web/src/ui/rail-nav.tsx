import { IconPlus, type Icon as TablerIcon } from "@tabler/icons-react"
import type { ReactNode } from "react"
import { RAIL_NAV_ICON, RAIL_NAV_PLUS, railNavRowClass } from "./page.ts"

export function RailNavRow({
  active = false,
  onSelect,
  plus = false,
  icon: RowIcon,
  children,
}: {
  active?: boolean
  onSelect: () => void
  plus?: boolean
  icon?: TablerIcon
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className={`rail-nav-row ${railNavRowClass(active)}`}
      aria-current={active ? "page" : undefined}
      onClick={onSelect}
    >
      {RowIcon ? <RowIcon className={RAIL_NAV_ICON} aria-hidden="true" /> : null}
      {children}
      {plus ? (
        <span className={RAIL_NAV_PLUS} aria-hidden="true">
          <IconPlus className="size-3.5" stroke={2.25} aria-hidden="true" />
        </span>
      ) : null}
    </button>
  )
}
