import { Reasoning } from "@sma1lboy/rove-ui/ai/reasoning.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useEffect, useState } from "react"

const THOUGHT =
  "The user wants the cent back. refundShare floors every part, so three lines of 33.33 give 99.99. Rounding to nearest could pay out more than was charged, which is worse. The safe fix is to floor every part and hand the remainder to the last line. I should also check that a single line still gets the whole refund, and that an empty order does not divide by zero. Then run the billing tests."

export default function ReasoningLive() {
  const [shown, setShown] = useState(THOUGHT.length)
  const [since, setSince] = useState(() => Date.now())
  const streaming = shown < THOUGHT.length
  useEffect(() => {
    if (!streaming && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const id = window.setTimeout(
      () => {
        if (!streaming) setSince(Date.now())
        setShown(streaming ? shown + 2 : 0)
      },
      streaming ? 30 : 4000,
    )
    return () => window.clearTimeout(id)
  }, [streaming, shown])
  return (
    <div className="flex min-h-40 w-full max-w-xl flex-col items-start gap-3">
      <Button
        size="sm"
        onClick={() => {
          setShown(0)
          setSince(Date.now())
        }}
      >
        Replay
      </Button>
      <Reasoning
        key={since}
        streaming={streaming}
        since={since}
        seconds={streaming ? undefined : 6}
        action={
          <Button size="sm" onClick={() => setShown(THOUGHT.length)}>
            Answer now
          </Button>
        }
      >
        {THOUGHT.slice(0, shown)}
      </Reasoning>
    </div>
  )
}
