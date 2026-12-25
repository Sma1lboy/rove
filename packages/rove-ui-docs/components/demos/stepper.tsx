import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Stepper } from "@sma1lboy/rove-ui/display/stepper.tsx"
import { useState } from "react"

const STEPS = [
  { label: "Pick a repo", note: "sma1lboy/rove" },
  { label: "Choose an engine", note: "Claude Code" },
  { label: "Describe the task" },
  { label: "Start" },
]

export default function StepperDemo() {
  const [at, setAt] = useState(1)
  return (
    <div className="flex w-full max-w-lg flex-col gap-5">
      <Stepper label="New session" steps={STEPS} current={at} onStep={setAt} />
      <div className="flex gap-2">
        <Button disabled={at === 0} onClick={() => setAt(at - 1)}>
          Back
        </Button>
        <Button tone="primary" disabled={at >= STEPS.length} onClick={() => setAt(at + 1)}>
          {at >= STEPS.length - 1 ? "Finish" : "Next"}
        </Button>
      </div>
    </div>
  )
}
