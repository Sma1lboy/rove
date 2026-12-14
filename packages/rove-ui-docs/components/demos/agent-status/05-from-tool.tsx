import { AgentStatus, agentStateFor } from "@sma1lboy/rove-ui/agent-status.tsx"

export default function AgentStatusFromTool() {
  return (
    <>
      <AgentStatus state={agentStateFor("Read")} label="Read" />
      <AgentStatus state={agentStateFor("Grep")} label="Grep" />
      <AgentStatus state={agentStateFor("Edit")} label="Edit" />
      <AgentStatus state={agentStateFor("Bash")} label="Bash" />
      <AgentStatus state={agentStateFor("Task")} label="Task" />
    </>
  )
}
