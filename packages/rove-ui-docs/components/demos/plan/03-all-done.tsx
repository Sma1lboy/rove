import { Plan, type PlanItem } from "@sma1lboy/rove-ui/ai/plan.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"

const STEPS = ["Reproduce the rounding bug", "Give the last line the remainder", "Add a test for three equal lines"]

export default function PlanAllDone() {
  const [done, setDone] = useState(STEPS.length)
  const items: PlanItem[] = STEPS.map((text, i) => ({ id: text, text, state: i < done ? "done" : "todo" }))
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <Plan title="Fix refund rounding" items={items} />
      <Button size="sm" className="self-start" onClick={() => setDone(done === STEPS.length ? 0 : done + 1)}>
        {done === STEPS.length ? "Start over" : "Finish the next step"}
      </Button>
    </div>
  )
}
