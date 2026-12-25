import type { DateRange } from "@sma1lboy/rove-ui/forms/calendar.tsx"
import { DatePicker } from "@sma1lboy/rove-ui/forms/date-picker.tsx"
import { useState } from "react"

const PRESETS = [
  { label: "Last 7 days", value: ["2026-12-12", "2026-12-18"] },
  { label: "Last 30 days", value: ["2026-11-19", "2026-12-18"] },
  { label: "This month", value: ["2026-12-01", "2026-12-31"] },
] as const

export default function DatePickerRange() {
  const [value, setValue] = useState<DateRange | null>(["2026-12-12", "2026-12-18"])
  return <DatePicker range label="Usage period" value={value} onPick={setValue} today="2026-12-18" presets={PRESETS} />
}
