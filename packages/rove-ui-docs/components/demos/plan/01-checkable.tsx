import { Plan, type PlanItem } from "@sma1lboy/rove-ui/ai/plan.tsx"
import { useState } from "react"

const START: PlanItem[] = [
  { id: "1", text: "Read the failing test", state: "done" },
  { id: "2", text: "Check how partial refunds are stored", state: "todo" },
  { id: "3", text: "Ask whether old refunds need a migration", state: "todo" },
]

export default function PlanCheckable() {
  const [items, setItems] = useState(START)
  return (
    <div className="w-full max-w-md rounded-panel bg-canvas p-4">
      <Plan
        card
        title={<span>Before you start on the rounding fix for refunds split across several lines</span>}
        titleTip="Before you start on the rounding fix for refunds split across several lines"
        items={items}
        onToggle={(id, done) =>
          setItems(items.map((item) => (item.id === id ? { ...item, state: done ? "done" : "todo" } : item)))
        }
      />
    </div>
  )
}
