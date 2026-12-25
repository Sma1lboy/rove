import { RadioGroup } from "@sma1lboy/rove-ui/forms/radio-group.tsx"
import { useState } from "react"

const MERGE = [
  { value: "squash", label: "Squash" },
  { value: "merge", label: "Merge commit" },
  { value: "rebase", label: "Rebase" },
  { value: "ff", label: "Fast-forward only", disabled: true },
] as const

export default function RadioGroupShortLabels() {
  const [value, setValue] = useState<string>("squash")
  return <RadioGroup label="How a pull request lands" columns value={value} picks={MERGE} onPick={setValue} />
}
