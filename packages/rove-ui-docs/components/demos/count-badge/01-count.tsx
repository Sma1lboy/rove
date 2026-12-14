import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CountBadge } from "@sma1lboy/rove-ui/count-badge.tsx"

export default function CountBadgeCount() {
  return (
    <>
      <span className="relative inline-flex">
        <Button>Inbox</Button>
        <CountBadge count={1} />
      </span>
      <span className="relative inline-flex">
        <Button>Inbox</Button>
        <CountBadge count={42} />
      </span>
      <span className="relative inline-flex">
        <Button>Inbox</Button>
        <CountBadge count={130} />
      </span>
    </>
  )
}
