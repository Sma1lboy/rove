import { logDaemonError } from "../infra/crash-log.ts"
import { AutomationsStore, defaultAutomationsPath } from "./automations-store.ts"

export async function initAutomationsStore(homeDir?: string): Promise<AutomationsStore> {
  const store = new AutomationsStore(defaultAutomationsPath(homeDir))
  await store.init().catch((err) => logDaemonError("automations-init", err))
  return store
}
