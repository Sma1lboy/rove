import { AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"

export default function AgentStatusLabel() {
  return (
    <>
      <AgentStatus state="executing" label="Running bun test" />
      <AgentStatus state="reading" label="Reading refund.ts" />
      <AgentStatus state="done" label="Tests passed" />
      <AgentStatus state="error" label="Build failed" />
    </>
  )
}
