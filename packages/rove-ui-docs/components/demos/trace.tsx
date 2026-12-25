import { Trace, type TraceSpan } from "@sma1lboy/rove-ui/ai/trace.tsx"
import { useState } from "react"

const SPANS: readonly TraceSpan[] = [
  {
    id: "turn",
    name: "Fix refund rounding",
    start: 0,
    duration: 8400,
    note: "The whole turn, from your message to the answer.",
  },
  {
    id: "plan",
    name: "Plan",
    start: 0,
    duration: 1200,
    depth: 1,
    tone: "primary",
    meta: "1.8k tok",
    note: "Sonnet decides what to read first.",
  },
  {
    id: "grep",
    name: "Grep refundShare",
    start: 1200,
    duration: 300,
    depth: 1,
    tone: "info",
    meta: "2 files",
    note: "Found in src/billing/refund.ts and test/refund.test.ts.",
  },
  {
    id: "read",
    name: "Read src/billing/refund.ts",
    start: 1500,
    duration: 200,
    depth: 1,
    tone: "info",
    note: "38 lines.",
  },
  {
    id: "think",
    name: "Think",
    start: 1700,
    duration: 2200,
    depth: 1,
    tone: "primary",
    meta: "3.1k tok",
    note: "Sonnet works out why three lines of 33.33 lose a cent.",
  },
  {
    id: "edit",
    name: "Edit src/billing/refund.ts",
    start: 3900,
    duration: 400,
    depth: 1,
    tone: "info",
    meta: "+4 −1",
    note: "The last line now takes what is left.",
  },
  {
    id: "test",
    name: "bun test billing",
    start: 4300,
    duration: 3800,
    depth: 1,
    tone: "success",
    meta: "14 pass",
    note: "The slowest step: the suite starts a database.",
  },
  {
    id: "answer",
    name: "Answer",
    start: 8100,
    duration: 300,
    depth: 1,
    tone: "primary",
    meta: "240 tok",
    note: "Sonnet writes the summary.",
  },
]
const LEGEND = [
  { tone: "primary", label: "Model" },
  { tone: "info", label: "Tool" },
  { tone: "success", label: "Command" },
] as const

export default function TraceDemo() {
  const [picked, setPicked] = useState("test")
  return (
    <Trace
      className="w-full max-w-2xl"
      title="Fix refund rounding"
      summary="5.1k tokens · $0.04"
      spans={SPANS}
      legend={LEGEND}
      selected={picked}
      onSelect={setPicked}
    />
  )
}
