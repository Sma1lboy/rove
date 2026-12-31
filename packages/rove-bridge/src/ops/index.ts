import { BridgeError } from "../transport/protocol.ts"
import { findOps } from "./bots/bot-group-find.ts"
import { followOps } from "./bots/bot-group-follow.ts"
import { groupOps } from "./bots/bot-groups.ts"
import { roleOps } from "./bots/bot-roles.ts"
import { sessionOps } from "./bots/bot-session-ops.ts"
import { chatOps } from "./bots/chat.ts"
import { connectorOps } from "./connectors.ts"
import { docOps } from "./files/docs.ts"
import { filesOps } from "./files/files.ts"
import { linkOps } from "./files/links.ts"
import { textOps } from "./files/text.ts"
import { githubAuthOps } from "./git/github-auth.ts"
import { githubOps } from "./git/github.ts"
import { PR_CHECKS_OPS } from "./git/pr-checks.ts"
import { reviewOps } from "./git/review-queue.ts"
import { VERDICT_OPS } from "./git/verdicts.ts"
import { computerOps } from "./machines/computers.ts"
import { devOps } from "./machines/dev.ts"
import { machineOps } from "./machines/machines.ts"
import { updateOps } from "./machines/update.ts"
import { welcomeOps } from "./machines/welcome.ts"
import { BACKGROUND_OPS } from "./session/background.ts"
import { contextOps } from "./session/context.ts"
import { insightOps } from "./session/insight.ts"
import { launchOps } from "./session/launch.ts"
import { modsOps } from "./session/mods.ts"
import { panelOps } from "./session/panel.ts"
import { promptOps } from "./session/prompts.ts"
import { rewindOps } from "./session/rewind.ts"
import { tabEngineOps } from "./session/tab-engine.ts"
import { TERMINAL_OPS } from "./session/terminal.ts"
import { usageReceiptOps } from "./session/usage-receipt.ts"
import { usageStatsOps } from "./session/usage-stats.ts"
import { WORKSPACE_OPS } from "./session/workspace.ts"
import { engineInstallOps } from "./settings/engine-install.ts"
import { keybindingsOps } from "./settings/keybindings.ts"
import { prefsOps } from "./settings/prefs.ts"
import { engineOps } from "./settings/settings-engines.ts"
import { settingsOps } from "./settings/settings.ts"
import { spaceOps } from "./spaces/space-ops.ts"
import { GATE_OPS } from "./tasks/gates.ts"
import { pagesOps } from "./tasks/pages.ts"
import { TASKOPS_OPS } from "./tasks/taskops.ts"
import { TASK_OPS } from "./tasks/tasks.ts"
import { hostedThemeOps } from "./theme/theme-hosted.ts"
import { themePackageOps } from "./theme/theme-packages.ts"
import { terminalThemeOps } from "./theme/theme-terminals.ts"
import type { OpSpec, OpTable } from "./types.ts"
import { voiceSetupOps } from "./voice/voice-setup.ts"
import { voiceOps } from "./voice/voice.ts"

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
  docOps,
  textOps,
  GATE_OPS,
  pagesOps,
  settingsOps,
  engineOps,
  engineInstallOps,
  insightOps,
  rewindOps,
  tabEngineOps,
  usageStatsOps,
  usageReceiptOps,
  updateOps,
  machineOps,
  devOps,
  linkOps,
  prefsOps,
  themePackageOps,
  hostedThemeOps,
  terminalThemeOps,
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
  sessionOps,
  roleOps,
  groupOps,
  findOps,
  followOps,
  PR_CHECKS_OPS,
  VERDICT_OPS,
  BACKGROUND_OPS,
  contextOps,
  voiceOps,
  voiceSetupOps,
  spaceOps,
)

export function servedOp(table: OpTable, op: string, local: boolean): OpSpec {
  const spec = table[op]
  if (!spec) throw new BridgeError("UNKNOWN_OP", `unknown op: ${op}`)
  if (spec.localOnly && !local) throw new BridgeError("LOCAL_ONLY", `${op} is only served on this machine`)
  return spec
}
