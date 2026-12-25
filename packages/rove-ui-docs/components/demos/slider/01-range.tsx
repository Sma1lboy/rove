import { Slider } from "@sma1lboy/rove-ui/forms/slider.tsx"
import { useState } from "react"

export default function SliderRange() {
  const [value, setValue] = useState<readonly [number, number]>([9, 18])
  return (
    <div className="w-full max-w-xs">
      <Slider
        label="Quiet hours"
        value={value}
        onChange={setValue}
        min={0}
        max={24}
        format={(n) => `${String(n).padStart(2, "0")}:00`}
        thumbLabels={["Quiet hours start", "Quiet hours end"]}
      />
    </div>
  )
}
