import { OptionList } from "@sma1lboy/rove-ui/option-list.tsx"
import { useState } from "react"

const ENGINES = [
  { id: "claude", label: "Claude", detail: "claude CLI" },
  { id: "codex", label: "Codex", detail: "codex CLI", note: "update" },
  { id: "antigravity", label: "Antigravity", detail: "agy CLI", disabled: true },
]

export default function OptionListDetailNoteDisabled() {
  const [engine, setEngine] = useState("claude")
  return (
    <div className="w-64 rounded-overlay border-hairline border-border/60 bg-popover shadow-popover">
      <OptionList autoFocus={false} heading="Engine" options={ENGINES} value={engine} onPick={setEngine} />
    </div>
  )
}
