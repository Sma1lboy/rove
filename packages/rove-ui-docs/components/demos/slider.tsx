import { Slider } from "@sma1lboy/rove-ui/forms/slider.tsx"
import { useState } from "react"

export default function SliderDemo() {
  const [value, setValue] = useState(4)
  return (
    <div className="w-full max-w-xs">
      <Slider
        label="Sessions at once"
        value={value}
        onChange={setValue}
        min={1}
        max={8}
        format={(n) => `${n} ${n === 1 ? "session" : "sessions"}`}
      />
    </div>
  )
}
