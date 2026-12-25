import { Calendar } from "@sma1lboy/rove-ui/forms/calendar.tsx"
import { useState } from "react"

export default function CalendarDemo() {
  const [value, setValue] = useState<string | null>("2026-12-24")
  return <Calendar label="Release day" value={value} onPick={setValue} today="2026-12-18" className="bg-canvas" />
}
