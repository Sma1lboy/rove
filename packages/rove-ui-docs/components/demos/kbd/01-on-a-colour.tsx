import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Keys } from "@sma1lboy/rove-ui/display/kbd.tsx"

export default function KbdGhostDemo() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <Button tone="primary" size="lg">
        Merge
        <Keys combo="mod+enter" tone="ghost" />
      </Button>
      <span className="inline-flex items-center gap-2 rounded-item bg-foreground px-3 py-1.5 text-meta font-medium text-background">
        Search
        <Keys combo="/" tone="ghost" />
      </span>
    </div>
  )
}
