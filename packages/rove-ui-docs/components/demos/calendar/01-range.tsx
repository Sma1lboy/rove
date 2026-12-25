import { Calendar, type DateRange } from "@sma1lboy/rove-ui/forms/calendar.tsx"
import { useState } from "react"

export default function CalendarRange() {
  const [value, setValue] = useState<DateRange | null>(["2026-12-21", "2027-01-03"])
  return (
    <Calendar
      range
      months={2}
      maxDays={21}
      label="Code freeze"
      value={value}
      onPick={setValue}
      today="2026-12-18"
      className="bg-canvas"
    />
  )
}
