import { AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"

export default function AgentStatusWorking() {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-x-6 gap-y-4 self-stretch grow">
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
    </div>
  )
}
