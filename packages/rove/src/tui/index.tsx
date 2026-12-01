import { ensureGlobalRoveHooks } from "@sma1lboy/rove-api/cli/hook-cmd.ts"
import { enforceResetGate } from "../cli/reset-gate.ts"
import { takeWelcome } from "../cli/welcome.ts"
import { takeWhatsNew } from "../cli/whats-new.ts"
import { publishRoveTerminalTitle } from "./lib/outer-terminal-title.ts"

export async function startTui(): Promise<void> {
  const whatsNewFrom = takeWhatsNew()
  const welcome = takeWelcome()

  enforceResetGate()

  publishRoveTerminalTitle()

  await ensureGlobalRoveHooks()

  const { loadPluginEngines } = await import("@sma1lboy/rove-core/engine/plugin-engines.ts")
  loadPluginEngines()

  const { startSkillStatus } = await import("../tui-react/workspace/skill-status.ts")
  startSkillStatus()

  const { startWorkspaceHost } = await import("../tui-react/workspace/start-workspace.tsx")
  await startWorkspaceHost({ whatsNewFrom, welcome })
}
