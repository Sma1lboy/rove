import { ToggleGroup } from "@sma1lboy/rove-ui/forms/toggle.tsx"
import { useState } from "react"

const STATES = [
  { value: "running", label: "Running" },
  { value: "waiting", label: "Needs you" },
  { value: "done", label: "Done" },
  { value: "failed", label: "Failed" },
] as const

export default function ToggleFilters() {
  const [value, setValue] = useState<string[]>(["running", "waiting"])
  return <ToggleGroup label="Show sessions that are" value={value} picks={STATES} onChange={setValue} />
}
