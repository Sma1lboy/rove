import { Slider } from "@sma1lboy/rove-ui/forms/slider.tsx"
import { useState } from "react"

export default function SliderLivePreview() {
  const [size, setSize] = useState(13)
  return (
    <div className="flex w-full max-w-xs flex-col gap-4">
      <div className="flex h-24 flex-col justify-center gap-1 overflow-hidden rounded-item bg-control px-4 font-mono text-foreground">
        <span className="truncate leading-[1.4]" style={{ fontSize: size }}>
          $ bun test refund
        </span>
        <span className="truncate leading-[1.4] text-muted-foreground" style={{ fontSize: size }}>
          12 pass, 0 fail
        </span>
      </div>
      <Slider label="Terminal text size" value={size} onChange={setSize} min={10} max={20} format={(n) => `${n} px`} />
    </div>
  )
}
