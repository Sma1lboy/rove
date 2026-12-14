import { AgentGlyph } from "@sma1lboy/rove-ui/agent-status.tsx"

export default function AgentStatusGlyph() {
  return (
    <>
      <AgentGlyph state="thinking" className="size-6" />
      <AgentGlyph state="executing" className="size-6 text-primary" />
      <AgentGlyph state="done" className="size-6 text-success" />
      <AgentGlyph state="error" className="size-6 text-destructive" />
    </>
  )
}
