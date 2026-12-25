import { Trace, type TraceSpan } from "@sma1lboy/rove-ui/ai/trace.tsx"
import { useState } from "react"

const SPANS: readonly TraceSpan[] = [
  { id: "turn", name: "Fix refund rounding", start: 0, duration: 8400 },
  { id: "plan", name: "Plan", start: 0, duration: 1200, depth: 1, tone: "primary", note: "1.8k tokens" },
  { id: "grep", name: "Grep refundShare", start: 1200, duration: 300, depth: 1, tone: "info" },
  { id: "read", name: "Read src/billing/refund.ts", start: 1500, duration: 200, depth: 1, tone: "info" },
  { id: "think", name: "Think", start: 1700, duration: 2200, depth: 1, tone: "primary", note: "3.1k tokens" },
  { id: "edit", name: "Edit src/billing/refund.ts", start: 3900, duration: 400, depth: 1, tone: "info" },
  { id: "test", name: "bun test billing", start: 4300, duration: 3800, depth: 1, tone: "success" },
  { id: "answer", name: "Answer", start: 8100, duration: 300, depth: 1, tone: "primary", note: "240 tokens" },
]
const LEGEND = [
  { tone: "primary", label: "Model" },
  { tone: "info", label: "Tool" },
  { tone: "success", label: "Command" },
] as const

export default function TraceDemo() {
  const [picked, setPicked] = useState("test")
  return <Trace className="w-full max-w-2xl" spans={SPANS} legend={LEGEND} selected={picked} onSelect={setPicked} />
}
