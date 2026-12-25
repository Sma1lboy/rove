import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"
import { useState } from "react"

const ROWS = [
  { tone: "accent", label: "Pin", title: "Refund rounding" },
  { tone: "danger", label: "Delete", title: "Old release script" },
  { tone: "neutral", label: "Archive", title: "Docs link check" },
] as const

export default function SwipeRowTone() {
  const [last, setLast] = useState("Swipe a row, or focus it and press Shift and the right arrow")
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <div className="flex flex-col divide-y-(--hairline) divide-border overflow-hidden rounded-panel border-hairline border-border/60 bg-panel">
        {ROWS.map(({ tone, label, title }) => (
          <SwipeRow key={tone} keys peek={132} right={{ label, tone, run: () => setLast(`${label}: ${title}`) }}>
            <button type="button" className="flex min-h-13 w-full items-center justify-between px-4 text-left">
              <span className="font-medium">{title}</span>
              <span className="text-meta text-muted-foreground">{tone}</span>
            </button>
          </SwipeRow>
        ))}
      </div>
      <span className="px-4 text-meta text-muted-foreground" aria-live="polite">
        {last}
      </span>
    </div>
  )
}
