import { AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"

export default function AgentStatusWorking() {
  return (
    <>
      <AgentStatus state="thinking" />
      <AgentStatus state="searching" />
      <AgentStatus state="reading" />
      <AgentStatus state="streaming" />
      <AgentStatus state="planning" />
      <AgentStatus state="executing" />
      <AgentStatus state="waiting" />
      <AgentStatus state="syncing" />
      <AgentStatus state="indexing" />
      <AgentStatus state="verifying" />
    </>
  )
}
