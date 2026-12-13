import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Fold, Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { useState } from "react"

export default function MotionDemo() {
  const [open, setOpen] = useState(true)
  const [count, setCount] = useState(3)
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <div className="flex items-center gap-3">
        <Button onClick={() => setOpen(!open)}>{open ? "Close" : "Open"}</Button>
        <Button onClick={() => setCount(count + 1)}>Add one</Button>
        <Swap on={count} className="font-mono">
          {count} sessions
        </Swap>
      </div>
      <Fold open={open}>
        <p className="m-0 text-meta text-muted-foreground">
          The body opens its own height, so what is under it slides.
        </p>
      </Fold>
    </div>
  )
}
