import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { useState } from "react"

export default function MotionDemo() {
  const [open, setOpen] = useState(true)
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <Button className="self-start" onClick={() => setOpen(!open)}>
        {open ? "Close" : "Open"}
      </Button>
      <Fold open={open}>
        <p className="m-0 text-meta text-muted-foreground">
          The body opens its own height, so what is under it slides.
        </p>
      </Fold>
    </div>
  )
}
