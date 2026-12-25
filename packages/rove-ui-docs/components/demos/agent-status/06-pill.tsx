import { AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"

const PILL = "rounded-control border-hairline border-border/60 bg-panel py-2 pr-4 pl-3"

export default function AgentStatusPill() {
  return (
    <>
      <AgentStatus state="executing" label="Running bun test" className={PILL} />
      <AgentStatus state="done" label="Tests passed" className={PILL} />
      <AgentStatus state="error" label="Build failed" className={PILL} />
    </>
  )
}
