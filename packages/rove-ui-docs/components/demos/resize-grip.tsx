import { ResizeGrip } from "@sma1lboy/rove-ui/resize-grip.tsx"

export default function ResizeGripDemo() {
  return (
    <div className="relative h-24 w-48 rounded-md border border-border bg-card">
      <ResizeGrip edge="right" />
    </div>
  )
}
