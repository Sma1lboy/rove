import { AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"

export default function AgentStatusSettled() {
  return (
    <>
      <AgentStatus state="done" />
      <AgentStatus state="error" />
    </>
  )
}
