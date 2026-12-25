import { Plan, type PlanItem } from "@sma1lboy/rove-ui/ai/plan.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useEffect, useState } from "react"

const TEXTS = [
  "Reproduce the rounding bug with a failing test",
  "Round once, at the end, in src/billing/refund.ts",
  "Run bun test billing",
  "Update the changelog",
]

export default function PlanLive() {
  const [at, setAt] = useState(TEXTS.length)
  useEffect(() => {
    const done = at >= TEXTS.length
    if (done && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const timer = window.setTimeout(() => setAt(done ? 0 : at + 1), done ? 4000 : 1400)
    return () => window.clearTimeout(timer)
  }, [at])
  const items: PlanItem[] = TEXTS.map((text, i) => ({
    id: String(i),
    text,
    state: i < at ? "done" : i === at ? "doing" : "todo",
  }))
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <Plan title="Fix refund rounding" items={items} />
      <Button size="sm" className="self-start" onClick={() => setAt(0)}>
        Replay
      </Button>
    </div>
  )
}
