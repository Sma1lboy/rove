import { CountBadge } from "@sma1lboy/rove-ui/count-badge.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

const TABS = [
  ["message", 0],
  ["inbox", 3],
  ["layout-kanban", 0],
] as const

export default function CountBadgeOnAnIcon() {
  return (
    <div className="flex gap-9 rounded-control bg-secondary px-8 py-3 text-muted-foreground">
      {TABS.map(([icon, count]) => (
        <span key={icon} className="relative grid">
          <Icon name={icon} size="lg" />
          {count > 0 && <CountBadge onIcon count={count} />}
        </span>
      ))}
    </div>
  )
}
