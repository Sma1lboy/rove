import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CountBadge } from "@sma1lboy/rove-ui/count-badge.tsx"

export default function CountBadgeDemo() {
  return (
    <span className="relative inline-flex">
      <Button>Inbox</Button>
      <CountBadge count={3} />
    </span>
  )
}
