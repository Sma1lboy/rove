import { Calendar } from "@sma1lboy/rove-ui/forms/calendar.tsx"
import { useState } from "react"

const weekend = (date: string) => [0, 6].includes(new Date(`${date}T00:00:00`).getDay())

export default function CalendarLimits() {
  const [value, setValue] = useState<string | null>(null)
  return (
    <Calendar
      label="Deploy window"
      value={value}
      onPick={setValue}
      today="2026-12-18"
      min="2026-12-18"
      max="2027-01-15"
      unavailable={weekend}
      weekStartsOn={1}
      className="bg-canvas"
    />
  )
}
