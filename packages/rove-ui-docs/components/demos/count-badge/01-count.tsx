import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CountBadge } from "@sma1lboy/rove-ui/count-badge.tsx"

export default function CountBadgeCount() {
  return (
    <div className="flex gap-10">
      {[1, 42, 130].map((count) => (
        <span key={count} className="relative inline-flex">
          <Button>Inbox</Button>
          <CountBadge count={count} />
        </span>
      ))}
    </div>
  )
}
