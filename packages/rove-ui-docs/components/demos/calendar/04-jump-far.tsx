import { Calendar } from "@sma1lboy/rove-ui/forms/calendar.tsx"
import { useState } from "react"

export default function CalendarJumpFar() {
  const [value, setValue] = useState<string | null>("2019-03-14")
  return (
    <Calendar
      jump
      label="First commit"
      value={value}
      onPick={setValue}
      today="2026-12-18"
      min="2005-04-07"
      max="2026-12-18"
      className="bg-canvas"
    />
  )
}
