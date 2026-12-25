import { DatePicker } from "@sma1lboy/rove-ui/forms/date-picker.tsx"
import { useState } from "react"

export default function DatePickerStates() {
  const [value, setValue] = useState<string | null>(null)
  return (
    <div className="flex w-full flex-col items-center gap-3">
      <DatePicker label="Start date" value={value} onPick={setValue} today="2026-12-18" invalid={value === null} />
      <DatePicker label="Locked date" value="2026-12-31" onPick={() => {}} today="2026-12-18" disabled />
    </div>
  )
}
