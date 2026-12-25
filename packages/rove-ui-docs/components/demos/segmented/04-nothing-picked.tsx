import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useState } from "react"

export default function SegmentedNothingPicked() {
  const [value, setValue] = useState("")
  return (
    <Segmented
      label="Review verdict"
      value={value}
      picks={[
        { value: "approve", label: "Approve" },
        { value: "changes", label: "Request changes" },
        { value: "skip", label: "Skip" },
      ]}
      onPick={setValue}
    />
  )
}
