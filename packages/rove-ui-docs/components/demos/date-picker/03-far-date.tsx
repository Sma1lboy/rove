import { DatePicker } from "@sma1lboy/rove-ui/forms/date-picker.tsx"
import { useState } from "react"

export default function DatePickerFarDate() {
  const [value, setValue] = useState<string | null>("2019-03-14")
  return (
    <DatePicker
      jump
      label="Project started"
      value={value}
      onPick={setValue}
      today="2026-12-18"
      min="2005-04-07"
      max="2026-12-18"
    />
  )
}
