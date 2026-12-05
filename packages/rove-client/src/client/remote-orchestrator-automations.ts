import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client"
import type { Automation, AutomationRun, AutomationRunStatus } from "@sma1lboy/rove-daemon/daemon/contracts"

export async function listAutomationsOp(client: RoveDaemonClient): Promise<{
  automations: Automation[]
  keepsDaemonAlive: boolean
  lastRunStatus?: Record<string, AutomationRunStatus>
  lastFailure?: Record<string, { readonly at: string; readonly reason: string }>
}> {
  return client.request("automation.list", {})
}

export async function createAutomationOp(
  client: RoveDaemonClient,
  input: {
    repo?: string
    name: string
    prompt: string
    schedule?: string
    eventTriggers?: Automation["eventTriggers"]
    webhook?: boolean
    scrubEnv?: boolean
    envAllow?: readonly string[]
    target?: Automation["target"]
  },
): Promise<{ automation: Automation }> {
  return client.request("automation.create", input)
}

export async function automationRunsOp(client: RoveDaemonClient, id: string): Promise<{ runs: AutomationRun[] }> {
  return client.request("automation.runs", { id })
}

export async function setAutomationEnabledOp(
  client: RoveDaemonClient,
  id: string,
  enabled: boolean,
): Promise<{ automation: Automation }> {
  return client.request("automation.update", { id, enabled })
}

export async function runAutomationNowOp(client: RoveDaemonClient, id: string): Promise<{ status: string }> {
  return client.request("automation.runNow", { id })
}

export async function deleteAutomationOp(client: RoveDaemonClient, id: string): Promise<{ deleted: boolean }> {
  return client.request("automation.delete", { id })
}
