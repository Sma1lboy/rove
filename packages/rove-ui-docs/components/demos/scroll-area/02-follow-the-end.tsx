import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ScrollArea } from "@sma1lboy/rove-ui/display/scroll-area.tsx"
import { useState } from "react"

export default function ScrollAreaFollowDemo() {
  const [lines, setLines] = useState(8)
  return (
    <div className="flex w-full max-w-xs flex-col gap-3">
      <ScrollArea
        label="Build log"
        stickToEnd
        className="h-40 rounded-overlay bg-canvas"
        contentClassName="p-3 font-mono text-meta leading-[1.7]"
      >
        {Array.from({ length: lines }, (_, i) => i + 1).map((n) => (
          <div key={n}>
            <span className="text-subtle-foreground">{String(n).padStart(3, "0")}</span> compiled part-{n}.tsx
          </div>
        ))}
      </ScrollArea>
      <Button className="self-start" onClick={() => setLines(lines + 3)}>
        Add three lines
      </Button>
    </div>
  )
}
