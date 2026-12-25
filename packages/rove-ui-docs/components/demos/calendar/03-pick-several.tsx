import { Calendar } from "@sma1lboy/rove-ui/forms/calendar.tsx"
import { useState } from "react"

export default function CalendarPickSeveral() {
  const [days, setDays] = useState<readonly string[]>(["2026-12-22", "2026-12-26", "2026-12-31"])
  return (
    <div className="flex flex-col items-start gap-2">
      <Calendar many label="On-call days" value={days} onPick={setDays} today="2026-12-18" className="bg-canvas" />
      <p className="m-0 pl-3 font-sans text-meta text-muted-foreground">
        {days.length === 0 ? "Nobody is on call yet." : `You are on call ${days.length} days this month.`}
      </p>
    </div>
  )
}
