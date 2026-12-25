import { CountPill } from "@sma1lboy/rove-ui/count-badge.tsx"

export default function CountBadgeInARow() {
  return (
    <div className="flex w-full max-w-xs items-center justify-between gap-3 rounded-panel border border-border/60 bg-panel py-3 pr-3 pl-4">
      <span>Routines that need you</span>
      <CountPill count={2} />
    </div>
  )
}
