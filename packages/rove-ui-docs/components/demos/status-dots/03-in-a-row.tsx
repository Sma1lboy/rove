import { StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"
import { useState } from "react"

export default function StatusDotsInARow() {
  const [done, setDone] = useState(0)
  return (
    <button
      type="button"
      className="flex w-full max-w-sm items-center gap-3 rounded-sm px-3 py-2 text-left hover:bg-accent"
      onClick={() => setDone(done ? 0 : Date.now())}
    >
      <StatusDots key={done} look={done ? "done" : "working"} since={done || Date.now()} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-body">Fix the login redirect</span>
        <span className="truncate font-mono text-meta text-muted-foreground">
          {done ? "finished, press to run again" : "editing auth.test.ts, press to finish"}
        </span>
      </span>
    </button>
  )
}
