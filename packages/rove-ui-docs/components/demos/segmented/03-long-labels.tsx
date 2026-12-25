import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useState } from "react"

export default function SegmentedLongLabels() {
  const [value, setValue] = useState("ask")
  return (
    <div className="w-full max-w-xs">
      <Segmented
        label="Before running a command"
        value={value}
        picks={[
          { value: "ask", label: "Ask every time" },
          { value: "safe", label: "Only ask for risky commands" },
          { value: "never", label: "Never ask" },
        ]}
        onPick={setValue}
      />
    </div>
  )
}
