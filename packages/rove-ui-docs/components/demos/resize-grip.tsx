import { ResizeGrip } from "@sma1lboy/rove-ui/resize-grip.tsx"
import { useRef, useState } from "react"

const fit = (width: number) => Math.max(120, Math.min(260, width))

export default function ResizeGripDemo() {
  const [width, setWidth] = useState(180)
  const from = useRef(width)
  return (
    <div className="flex h-44 w-full max-w-md overflow-hidden rounded-panel border-hairline border-border/60 bg-panel text-meta">
      <div className="relative flex flex-none flex-col gap-0.5 bg-canvas p-2 font-medium" style={{ width }}>
        <span className="px-2.5 py-1.5 text-subtle-foreground">Sessions</span>
        <span className="truncate rounded-item bg-selected px-2.5 py-2">Fix the login redirect</span>
        <span className="truncate px-2.5 py-2">Rounding in refunds</span>
        <ResizeGrip
          edge="right"
          title="Resize the list"
          onResizeStart={() => {
            from.current = width
          }}
          onResize={(dx) => setWidth(fit(from.current + dx))}
          onNudge={(dx) => setWidth(fit(width + dx))}
        />
      </div>
      <p className="m-0 min-w-0 flex-1 p-4 text-muted-foreground">
        Drag the line between the two panes, or focus it and press the arrow keys.
      </p>
    </div>
  )
}
