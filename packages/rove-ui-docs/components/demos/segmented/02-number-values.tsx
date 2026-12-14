import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useState } from "react"

export default function SegmentedNumberValues() {
  const [value, setValue] = useState(2)
  return (
    <Segmented
      label="Parallel sessions"
      value={value}
      picks={[
        { value: 1, label: "1" },
        { value: 2, label: "2" },
        { value: 4, label: "4" },
        { value: 8, label: "8" },
      ]}
      onPick={setValue}
    />
  )
}
