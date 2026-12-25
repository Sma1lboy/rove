import { ToolCall, type ToolState } from "@sma1lboy/rove-ui/ai/tool-call.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useEffect, useState } from "react"

const STEPS = [
  { name: "Grep", summary: "refundShare", ms: 900, output: "src/billing/refund.ts:12\ntest/refund.test.ts:3" },
  { name: "Read", summary: "src/billing/refund.ts", ms: 700, output: "38 lines" },
  { name: "Edit", summary: "src/billing/refund.ts", ms: 1200, output: "Changed 3 lines." },
  { name: "Bash", summary: "bun test billing", ms: 2600, output: "14 pass, 0 fail" },
] as const

export default function ToolCallsInTurn() {
  const [at, setAt] = useState<number>(STEPS.length)
  const [began, setBegan] = useState(() => Date.now())
  useEffect(() => {
    const step = STEPS[at]
    if (!step && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const id = window.setTimeout(
      () => {
        setAt(step ? at + 1 : 0)
        setBegan(Date.now())
      },
      step ? step.ms : 4000,
    )
    return () => window.clearTimeout(id)
  }, [at])
  const state = (i: number): ToolState => (i < at ? "ok" : i === at ? "running" : "waiting")
  return (
    <div className="flex w-full max-w-xl flex-col items-start gap-3">
      <Button
        size="sm"
        onClick={() => {
          setAt(0)
          setBegan(Date.now())
        }}
      >
        Replay
      </Button>
      <div className="flex w-full flex-col">
        {STEPS.map((step, i) => (
          <ToolCall
            key={step.name + step.summary}
            name={step.name}
            summary={step.summary}
            state={state(i)}
            since={i === at ? began : undefined}
            duration={i < at ? `${(step.ms / 1000).toFixed(1)}s` : undefined}
            output={i < at ? step.output : undefined}
          />
        ))}
      </div>
    </div>
  )
}
