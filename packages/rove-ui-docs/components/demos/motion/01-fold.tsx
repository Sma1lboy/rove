import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { useState } from "react"

export default function MotionFold() {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex w-full max-w-sm flex-col gap-2 rounded-panel border-hairline border-border/60 bg-panel p-4">
      <Button className="self-start" onClick={() => setOpen(!open)}>
        {open ? "Hide diff summary" : "Show diff summary"}
      </Button>
      <Fold open={open}>
        <p className="m-0 text-meta text-muted-foreground">3 files changed, 42 insertions, 7 deletions.</p>
      </Fold>
      <p className="m-0 text-meta text-muted-foreground">This line moves with the fold.</p>
    </div>
  )
}
