import { OptionList } from "@sma1lboy/rove-ui/option-list.tsx"
import { Popover } from "@sma1lboy/rove-ui/popover.tsx"
import { useState } from "react"

const ENGINES = [
  { id: "claude", label: "Claude" },
  { id: "codex", label: "Codex" },
  { id: "antigravity", label: "Antigravity" },
]

export default function PopoverWithOptions() {
  const [engine, setEngine] = useState("claude")
  return (
    <Popover label={`Engine: ${engine}`} title="Pick an engine">
      {(close) => (
        <OptionList
          heading="Engine"
          options={ENGINES}
          value={engine}
          onPick={(id) => {
            setEngine(id)
            close()
          }}
        />
      )}
    </Popover>
  )
}
