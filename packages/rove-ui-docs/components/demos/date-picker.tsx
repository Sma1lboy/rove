import { DatePicker } from "@sma1lboy/rove-ui/forms/date-picker.tsx"
import { useState } from "react"

export default function DatePickerDemo() {
  const [value, setValue] = useState<string | null>("2026-12-24")
  return <DatePicker label="Due date" value={value} onPick={setValue} today="2026-12-18" />
}
