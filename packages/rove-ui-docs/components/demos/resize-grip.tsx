import { ResizeGrip } from "@sma1lboy/rove-ui/resize-grip.tsx"
import { useState } from "react"

export default function ResizeGripDemo() {
  const [width, setWidth] = useState(120)
  return (
    <div className="flex h-28 w-full max-w-xs overflow-hidden rounded-md border border-border text-meta">
      <div className="relative flex flex-none flex-col gap-1 bg-card p-2" style={{ width }}>
        <span className="text-muted-foreground">Sessions</span>
        <span className="truncate">Fix the login redirect</span>
        <span className="truncate">Rounding in refunds</span>
        <ResizeGrip
          edge="right"
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
            const left = e.currentTarget.parentElement?.getBoundingClientRect().left ?? 0
            setWidth(Math.max(80, Math.min(220, e.clientX - left)))
          }}
        />
      </div>
      <div className="min-w-0 flex-1 p-2 text-muted-foreground">Drag the line between the two panes.</div>
    </div>
  )
}
