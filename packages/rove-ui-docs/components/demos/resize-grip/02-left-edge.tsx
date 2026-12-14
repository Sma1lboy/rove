import { ResizeGrip } from "@sma1lboy/rove-ui/resize-grip.tsx"
import { useState } from "react"

export default function ResizeGripLeftEdge() {
  const [width, setWidth] = useState(180)
  return (
    <div className="flex h-32 w-full max-w-md overflow-hidden rounded-md border border-border">
      <div className="min-w-0 flex-1 p-3 text-meta text-muted-foreground">{Math.round(width)}px</div>
      <div className="relative flex-none bg-card p-3 text-meta text-muted-foreground" style={{ width }}>
        Drag my left edge
        <ResizeGrip
          edge="left"
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
            const right = e.currentTarget.parentElement?.getBoundingClientRect().right ?? 0
            setWidth(Math.max(120, Math.min(320, right - e.clientX)))
          }}
        />
      </div>
    </div>
  )
}
