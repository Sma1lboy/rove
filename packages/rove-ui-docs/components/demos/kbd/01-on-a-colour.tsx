import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Keys } from "@sma1lboy/rove-ui/display/kbd.tsx"

export default function KbdGhostDemo() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <Button tone="primary" size="lg">
        Merge
        <Keys combo="mod+enter" tone="ghost" />
      </Button>
      <Button tone="danger" size="lg">
        Delete
        <Keys combo="mod+backspace" tone="ghost" />
      </Button>
    </div>
  )
}
