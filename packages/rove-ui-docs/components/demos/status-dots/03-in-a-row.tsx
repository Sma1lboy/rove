import { StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"
import { useState } from "react"

export default function StatusDotsInARow() {
  const [done, setDone] = useState(0)
  return (
    <button
      type="button"
      className="flex w-full max-w-sm items-center gap-3.5 rounded-panel border-hairline border-border/60 bg-panel px-4 py-3 text-left transition-colors duration-120 hover:bg-secondary"
      onClick={() => setDone(done ? 0 : Date.now())}
    >
      <StatusDots key={done} look={done ? "done" : "working"} since={done || Date.now()} />
      <span className="flex min-w-0 flex-col gap-1">
        <span className="truncate text-body font-medium">Fix the login redirect</span>
        <span className="truncate text-meta text-muted-foreground">
          {done ? "Finished. Press to run it again." : "Editing auth.test.ts. Press to finish."}
        </span>
      </span>
    </button>
  )
}
