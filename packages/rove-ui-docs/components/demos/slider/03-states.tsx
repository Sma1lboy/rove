import { Slider } from "@sma1lboy/rove-ui/forms/slider.tsx"
import { useState } from "react"

export default function SliderStates() {
  const [value, setValue] = useState(0.3)
  return (
    <div className="flex w-full max-w-xs flex-col gap-5">
      <Slider label="Volume" bare value={value} onChange={setValue} min={0} max={1} step={0.01} />
      <Slider
        label="Token budget"
        value={0.6}
        onChange={() => {}}
        min={0}
        max={1}
        step={0.01}
        format={{ style: "percent" }}
        disabled
      />
    </div>
  )
}
