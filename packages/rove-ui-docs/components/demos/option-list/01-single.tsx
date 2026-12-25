import { OptionList } from "@sma1lboy/rove-ui/option-list.tsx"
import { useState } from "react"

const ENGINES = [
  { id: "claude", label: "Claude" },
  { id: "codex", label: "Codex" },
  { id: "antigravity", label: "Antigravity" },
]

export default function OptionListSingle() {
  const [engine, setEngine] = useState("claude")
  return (
    <div className="w-64 rounded-overlay border-hairline border-border/60 bg-popover shadow-popover">
      <OptionList autoFocus={false} heading="Engine" options={ENGINES} value={engine} onPick={setEngine} />
    </div>
  )
}
