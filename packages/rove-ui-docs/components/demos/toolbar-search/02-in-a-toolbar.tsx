import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { NumberField } from "@sma1lboy/rove-ui/number-field.tsx"
import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { ToolbarSearch } from "@sma1lboy/rove-ui/toolbar-search.tsx"
import { useState } from "react"

const STATES = [
  { value: "all", label: "All sessions" },
  { value: "running", label: "Running" },
  { value: "done", label: "Done" },
] as const

export default function ToolbarSearchInAToolbar() {
  const [query, setQuery] = useState("")
  const [state, setState] = useState<string>("all")
  const [days, setDays] = useState(30)
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 w-narrow:w-full w-narrow:flex-nowrap">
      <ToolbarSearch
        label="Search sessions"
        value={query}
        onChange={setQuery}
        className="w-narrow:min-w-0 w-narrow:flex-1"
      />
      <Select filled label="State" value={state} picks={STATES} onPick={setState} />
      <span className="contents w-narrow:hidden">
        <NumberField label="Days" value={days} min={1} max={90} onCommit={setDays} />
      </span>
      <Button size="lg" tone="primary" className="flex-none" aria-label="New session">
        <Icon name="add" />
        <span className="w-narrow:hidden">New session</span>
      </Button>
    </div>
  )
}
