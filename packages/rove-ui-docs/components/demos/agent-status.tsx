import { AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"

export default function AgentStatusDemo() {
  return (
    <>
      <AgentStatus state="thinking" />
      <AgentStatus state="reading" />
      <AgentStatus state="executing" />
      <AgentStatus state="done" />
      <AgentStatus state="error" />
    </>
  )
}
