import { ResizeGrip } from "@sma1lboy/rove-ui/resize-grip.tsx"
import { useRef, useState } from "react"

const fit = (width: number) => Math.max(120, Math.min(320, width))

export default function ResizeGripLeftEdge() {
  const [width, setWidth] = useState(180)
  const from = useRef(width)
  return (
    <div className="flex h-32 w-full max-w-md overflow-hidden rounded-panel border-hairline border-border/60 bg-panel">
      <div className="min-w-0 flex-1 p-4 text-meta text-muted-foreground tabular-nums">{Math.round(width)}px</div>
      <div className="relative flex-none bg-canvas p-4 text-meta text-subtle-foreground" style={{ width }}>
        Drag my left edge, or focus it and press the arrow keys
        <ResizeGrip
          edge="left"
          title="Resize the panel"
          onResizeStart={() => {
            from.current = width
          }}
          onResize={(dx) => setWidth(fit(from.current - dx))}
          onNudge={(dx) => setWidth(fit(width - dx))}
        />
      </div>
    </div>
  )
}
