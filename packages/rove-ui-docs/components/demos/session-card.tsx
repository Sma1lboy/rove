import { SessionCard } from "@sma1lboy/rove-ui/ai/session-card.tsx"
import { useState } from "react"

export default function SessionCardDemo() {
  const [open, setOpen] = useState(false)
  return (
    <div className="w-full max-w-sm rounded-panel bg-canvas p-4">
      <SessionCard
        title="Fix refund rounding on partial refunds"
        state="working"
        updated="2m"
        preview="Running bun test billing"
        branch="fix/refund-rounding"
        model="Sonnet"
        usage={{ percent: 42 }}
        added={12}
        removed={3}
        selected={open}
        onOpen={() => setOpen(!open)}
      />
    </div>
  )
}
