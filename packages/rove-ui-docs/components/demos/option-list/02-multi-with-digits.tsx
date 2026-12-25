import { OptionList } from "@sma1lboy/rove-ui/option-list.tsx"
import { useState } from "react"

const ENGINES = [
  { id: "claude", label: "Claude" },
  { id: "codex", label: "Codex" },
  { id: "antigravity", label: "Antigravity" },
]

export default function OptionListMultiWithDigits() {
  const [picked, setPicked] = useState<readonly string[]>(["claude"])
  return (
    <div className="w-64 rounded-overlay border-hairline border-border/60 bg-popover shadow-popover">
      <OptionList
        autoFocus={false}
        heading="Engines"
        digits
        options={ENGINES}
        value=""
        values={picked}
        onPick={(id) => setPicked(picked.includes(id) ? picked.filter((each) => each !== id) : [...picked, id])}
      />
    </div>
  )
}
