import { RadioGroup } from "@sma1lboy/rove-ui/forms/radio-group.tsx"
import { useState } from "react"

const PLANS = [
  { value: "free", label: "Free", hint: "Two sessions at once on one machine.", trail: "$0" },
  { value: "pro", label: "Pro", hint: "Eight sessions, every engine, phone access.", trail: "$12" },
  { value: "team", label: "Team", hint: "Shared machines and one bill.", trail: "$29" },
] as const

export default function RadioGroupCards() {
  const [value, setValue] = useState<string>("pro")
  return (
    <div className="w-full max-w-sm">
      <RadioGroup label="Plan" look="cards" value={value} picks={PLANS} onPick={setValue} />
    </div>
  )
}
