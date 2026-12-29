import { pinnedTabSpec } from "../../tabs/terminal-tab-argv.ts"
import type { EngineTab } from "../../tabs/terminal-tabs-core.ts"
import type { VendorId } from "../../types/vendor.ts"
import { engineLaunchArgv } from "../core/engine-presets.ts"
import type { EnginePinSource } from "../core/engine-presets.ts"
import { protocolEntry } from "../core/registry.ts"
import { hostedScreen, inputBoxEmpty } from "../session/hosted-screen-readiness.ts"
import type { HostedSessionRpc } from "../session/hosted-session.ts"
import { classifyScreen } from "./screen-state.ts"

export async function lostByStopping(
  rpc: HostedSessionRpc,
  key: string,
  task: EnginePinSource & { readonly worktreePath?: string | null; readonly modelEffort?: string },
  tab: EngineTab,
): Promise<string | null> {
  const vendor = (tab.vendor ?? task.vendor) as VendorId | undefined
  if (!vendor || !tab.sessionId || !task.worktreePath) return "cannot be resumed"
  const entry = protocolEntry(vendor)
  const transcriptPath = await entry.history.transcriptPath?.(tab.sessionId, task.worktreePath)
  if (!transcriptPath) return "without a saved conversation"
  const manifest = entry.screenManifest ?? entry.promptScreen
  const screen = await hostedScreen(rpc, key)
  if (screen === null || (manifest && classifyScreen(manifest, screen) === "blocked")) return "asking on screen"
  if (!(await inputBoxEmpty(rpc, key, vendor))) return "with text in its input box, or a box Rove cannot read"
  if (!entry.resumeChanges) return "in an engine that does not say what a restart changes"
  const argv = engineLaunchArgv(
    pinnedTabSpec(tab, task) ?? {
      command: task.command,
      vendor: task.vendor,
      effort: task.modelEffort,
      model: task.model,
    },
  )
  return entry.resumeChanges({ transcriptPath, argv, screen })
}
