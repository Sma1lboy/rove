import { Trace, type TraceSpan } from "@sma1lboy/rove-ui/ai/trace.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useEffect, useState } from "react"

const PLAN: readonly Omit<TraceSpan, "duration" | "state">[] = [
  { id: "plan", name: "Plan", start: 0, depth: 1, tone: "primary" },
  { id: "grep", name: "Grep refundShare", start: 1200, depth: 1, tone: "info" },
  { id: "read", name: "Read src/billing/refund.ts", start: 1500, depth: 1, tone: "info" },
  { id: "think", name: "Think", start: 1700, depth: 1, tone: "primary" },
  { id: "test", name: "bun test billing", start: 3900, depth: 1, tone: "success" },
]
const END = 7000
const STEP = 100

export default function TraceLive() {
  const [now, setNow] = useState(END)
  useEffect(() => {
    const done = now >= END
    if (done && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const id = window.setTimeout(() => setNow(done ? 0 : Math.min(END, now + STEP)), done ? 4000 : STEP)
    return () => window.clearTimeout(id)
  }, [now])
  const started = PLAN.filter((span) => span.start <= now)
  const spans: TraceSpan[] = [
    { id: "turn", name: "Fix refund rounding", start: 0, duration: now, state: now < END ? "running" : "ok" },
    ...started.map((span, i): TraceSpan => {
      const end = PLAN[i + 1]?.start ?? END
      return { ...span, duration: Math.min(now, end) - span.start, state: now < end ? "running" : "ok" }
    }),
  ]
  return (
    <div className="flex min-h-72 w-full max-w-2xl flex-col gap-4">
      <Button size="sm" className="self-start" onClick={() => setNow(0)}>
        Replay
      </Button>
      <Trace spans={spans} total={END} now={now < END ? now : undefined} title="Running" />
    </div>
  )
}
