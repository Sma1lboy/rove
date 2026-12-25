import { AGENT_STATES, AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"

const STEPS = ["thinking", "reading", "executing", "done", "thinking", "error"] as const

export default function AgentStatusChangingState() {
  const [at, setAt] = useState(0)
  const state = STEPS[at % STEPS.length] ?? AGENT_STATES[0]
  return (
    <>
      <AgentStatus state={state} className="w-28" />
      <Button onClick={() => setAt(at + 1)}>Next state</Button>
    </>
  )
}
