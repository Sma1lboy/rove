import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CountBadge } from "@sma1lboy/rove-ui/count-badge.tsx"
import { useState } from "react"

export default function CountBadgeLive() {
  const [count, setCount] = useState(3)
  return (
    <>
      <span className="relative inline-flex">
        <Button onClick={() => setCount(0)}>Inbox</Button>
        {count > 0 && <CountBadge count={count} />}
      </span>
      <Button onClick={() => setCount(count + 1)}>A message arrives</Button>
    </>
  )
}
