import { BridgeError } from "../transport/protocol.ts"
import { BACKGROUND_OPS } from "./background.ts"
import { findOps } from "./bot-group-find.ts"
import { followOps } from "./bot-group-follow.ts"
import { groupOps } from "./bot-groups.ts"
import { roleOps } from "./bot-roles.ts"
import { chatOps } from "./chat.ts"
import { computerOps } from "./computers.ts"
import { connectorOps } from "./connectors.ts"
import { contextOps } from "./context.ts"
import { devOps } from "./dev.ts"
import { filesOps } from "./files.ts"
import { GATE_OPS } from "./gates.ts"
import { githubAuthOps } from "./github-auth.ts"
import { githubOps } from "./github.ts"
import { insightOps } from "./insight.ts"
import { keybindingsOps } from "./keybindings.ts"
import { launchOps } from "./launch.ts"
import { linkOps } from "./links.ts"
import { machineOps } from "./machines.ts"
import { modsOps } from "./mods.ts"
import { pagesOps } from "./pages.ts"
import { panelOps } from "./panel.ts"
import { PR_CHECKS_OPS } from "./pr-checks.ts"
import { prefsOps } from "./prefs.ts"
import { promptOps } from "./prompts.ts"
import { reviewOps } from "./review-queue.ts"
import { routingOps } from "./routing.ts"
import { engineOps } from "./settings-engines.ts"
import { settingsOps } from "./settings.ts"
import { TASKOPS_OPS } from "./taskops.ts"
import { TASK_OPS } from "./tasks.ts"
import { TERMINAL_OPS } from "./terminal.ts"
import { hostedThemeOps } from "./theme-hosted.ts"
import { themePackageOps } from "./theme-packages.ts"
import { terminalThemeOps } from "./theme-terminals.ts"
import type { OpSpec, OpTable } from "./types.ts"
import { updateOps } from "./update.ts"
import { usageStatsOps } from "./usage-stats.ts"
import { voiceSetupOps } from "./voice-setup.ts"
import { voiceOps } from "./voice.ts"
import { welcomeOps } from "./welcome.ts"
import { WORKSPACE_OPS } from "./workspace.ts"

export function mergeOpTables(...tables: readonly OpTable[]): OpTable {
  const merged: Record<string, OpTable[string]> = {}
  for (const table of tables) {
    for (const [name, spec] of Object.entries(table)) {
      if (name in merged) throw new BridgeError("DUPLICATE_OP", `op ${name} is registered twice`)
      merged[name] = spec
    }
  }
  return merged
}

export const AREA_OPS: OpTable = mergeOpTables(
  TASK_OPS,
  TERMINAL_OPS,
  filesOps,
  GATE_OPS,
  pagesOps,
  settingsOps,
  engineOps,
  insightOps,
  usageStatsOps,
  updateOps,
  machineOps,
  devOps,
  linkOps,
  prefsOps,
  themePackageOps,
  hostedThemeOps,
  terminalThemeOps,
  routingOps,
  TASKOPS_OPS,
  WORKSPACE_OPS,
  welcomeOps,
  keybindingsOps,
  launchOps,
  modsOps,
  promptOps,
  panelOps,
  githubOps,
  reviewOps,
  githubAuthOps,
  connectorOps,
  computerOps,
  chatOps,
  roleOps,
  groupOps,
  findOps,
  followOps,
  PR_CHECKS_OPS,
  BACKGROUND_OPS,
  contextOps,
  voiceOps,
  voiceSetupOps,
)

export function servedOp(table: OpTable, op: string, local: boolean): OpSpec {
  const spec = table[op]
  if (!spec) throw new BridgeError("UNKNOWN_OP", `unknown op: ${op}`)
  if (spec.localOnly && !local) throw new BridgeError("LOCAL_ONLY", `${op} is only served on this machine`)
  return spec
}
