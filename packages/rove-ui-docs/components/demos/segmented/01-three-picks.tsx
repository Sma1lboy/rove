import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useState } from "react"

export default function SegmentedThreePicks() {
  const [value, setValue] = useState("split")
  return (
    <Segmented
      label="Diff layout"
      value={value}
      picks={[
        { value: "split", label: "Split" },
        { value: "unified", label: "Unified" },
        { value: "off", label: "Off" },
      ]}
      onPick={setValue}
    />
  )
}
