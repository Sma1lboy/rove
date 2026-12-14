import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"
import { useState } from "react"

export default function SwipeRowBothSides() {
  const [last, setLast] = useState("Drag the row sideways on a touch screen")
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <SwipeRow
        left={{ label: "Pin", tone: "accent", run: () => setLast("Pinned") }}
        right={{ label: "Delete", tone: "danger", run: () => setLast("Deleted") }}
      >
        <div className="px-3 py-2.5">Fix the flaky login test</div>
      </SwipeRow>
      <span className="text-meta text-muted-foreground">{last}</span>
    </div>
  )
}
