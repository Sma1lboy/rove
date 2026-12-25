import { Slider } from "@sma1lboy/rove-ui/forms/slider.tsx"
import { useState } from "react"

const EFFORT = [
  { value: 0, label: "Low" },
  { value: 1, label: "Medium" },
  { value: 2, label: "High" },
  { value: 3, label: "Max" },
] as const

export default function SliderTicks() {
  const [value, setValue] = useState(2)
  return (
    <div className="w-full max-w-xs">
      <Slider
        label="Reasoning effort"
        value={value}
        onChange={setValue}
        min={0}
        max={3}
        ticks={EFFORT}
        format={(n) => EFFORT[n]?.label ?? ""}
      />
    </div>
  )
}
