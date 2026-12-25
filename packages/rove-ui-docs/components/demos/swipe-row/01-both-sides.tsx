import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"
import { useState } from "react"

export default function SwipeRowBothSides() {
  const [last, setLast] = useState("Drag the row sideways on a touch screen")
  return (
    <div className="flex w-full max-w-sm flex-col gap-2.5">
      <div className="overflow-hidden rounded-panel border-hairline border-border/60 bg-panel">
        <SwipeRow
          left={{ label: "Archive", tone: "danger", run: () => setLast("Archived") }}
          right={{ label: "Pin", tone: "accent", run: () => setLast("Pinned") }}
        >
          <div className="flex min-h-13 items-center px-4 font-medium">Fix the flaky login test</div>
        </SwipeRow>
      </div>
      <span className="px-4 text-meta text-muted-foreground">{last}</span>
    </div>
  )
}
