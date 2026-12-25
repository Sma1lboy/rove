import { Combobox } from "@sma1lboy/rove-ui/forms/combobox.tsx"
import { useState } from "react"

const BRANCHES = [
  { value: "main", label: "main" },
  { value: "develop", label: "develop" },
  { value: "fix/refund-rounding", label: "fix/refund-rounding" },
  { value: "feat/phone-voice", label: "feat/phone-voice" },
  { value: "chore/bump-bun", label: "chore/bump-bun" },
  { value: "release/2026.12", label: "release/2026.12" },
] as const

export default function ComboboxDemo() {
  const [value, setValue] = useState<string | null>("main")
  return (
    <Combobox label="Base branch" placeholder="Search branches" options={BRANCHES} value={value} onPick={setValue} />
  )
}
