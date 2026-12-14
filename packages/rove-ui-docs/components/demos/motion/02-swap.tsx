import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { useState } from "react"

export default function MotionSwap() {
  const [count, setCount] = useState(3)
  return (
    <>
      <Button onClick={() => setCount(count + 1)}>Add one</Button>
      <Swap on={count} className="font-mono">
        {count} sessions
      </Swap>
    </>
  )
}
