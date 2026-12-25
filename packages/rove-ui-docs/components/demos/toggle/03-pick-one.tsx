import { ToggleGroup } from "@sma1lboy/rove-ui/forms/toggle.tsx"
import { useState } from "react"

const VIEWS = [
  { value: "list", label: "List", icon: "list" },
  { value: "board", label: "Board", icon: "layout-kanban" },
  { value: "table", label: "Table", icon: "table" },
] as const

export default function TogglePickOne() {
  const [value, setValue] = useState<string[]>(["board"])
  return <ToggleGroup label="Group by" single value={value} picks={VIEWS} onChange={setValue} />
}
