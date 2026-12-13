import { OptionList } from "@sma1lboy/rove-ui/option-list.tsx"
import { Popover } from "@sma1lboy/rove-ui/popover.tsx"
import { useState } from "react"

const ENGINES = [
  { id: "claude", label: "Claude", detail: "claude CLI" },
  { id: "codex", label: "Codex", detail: "codex CLI" },
  { id: "gemini", label: "Gemini", detail: "agy CLI" },
]

export default function OptionListDemo() {
  const [picked, setPicked] = useState<readonly string[]>(["claude"])
  return (
    <Popover label={`${picked.length} picked`} title="Pick engines">
      {() => (
        <OptionList
          heading="Engines"
          digits
          options={ENGINES}
          value=""
          values={picked}
          onPick={(id) => setPicked(picked.includes(id) ? picked.filter((each) => each !== id) : [...picked, id])}
        />
      )}
    </Popover>
  )
}
