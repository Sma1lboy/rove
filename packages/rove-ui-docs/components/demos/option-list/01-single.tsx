import { OptionList } from "@sma1lboy/rove-ui/option-list.tsx"
import { useState } from "react"

const ENGINES = [
  { id: "claude", label: "Claude" },
  { id: "codex", label: "Codex" },
  { id: "gemini", label: "Gemini" },
]

export default function OptionListSingle() {
  const [engine, setEngine] = useState("claude")
  return (
    <div className="w-64">
      <OptionList autoFocus={false} heading="Engine" options={ENGINES} value={engine} onPick={setEngine} />
    </div>
  )
}
