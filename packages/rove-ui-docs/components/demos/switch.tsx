import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { useState } from "react"

export default function SwitchDemo() {
  const [on, setOn] = useState(true)
  return (
    <div className="flex w-full max-w-xs items-center justify-between gap-3 rounded-md border border-border bg-card px-3 py-2">
      <span>Notify when a session finishes</span>
      <Switch on={on} aria-label="Notify when a session finishes" onClick={() => setOn(!on)} />
    </div>
  )
}
