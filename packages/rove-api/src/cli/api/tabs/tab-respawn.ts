import { engineLaunchArgv } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import {
  type EngineSessionLaunch,
  buildEngineSessionLaunch,
} from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import type { GatewayEndpointEnv } from "@sma1lboy/rove-core/state/integrations/provider-gateway.ts"
import { readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { engineTabArgv, pinnedTabSpec, tabForResume } from "@sma1lboy/rove-core/tabs/terminal-tab-argv.ts"
import type { EngineTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { PtySessionInfo } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import type { TaskRepoView } from "@sma1lboy/rove-daemon/task-tree.ts"

export interface RestoredTabRef {
  readonly tab: string
  readonly sessionId?: string
}

export function restoredTabsOf(
  sessions: readonly PtySessionInfo[],
  taskId: string,
  exceptKey?: string,
): RestoredTabRef[] {
  const prefix = `${taskId}::`
  const ids: string[] = []
  for (const s of sessions) {
    if (s.alive || s.restored !== true || s.key === exceptKey || !s.key.startsWith(prefix)) continue
    const tab = s.key.slice(prefix.length)
    if (tab.includes("::")) continue
    if (!ids.includes(tab)) ids.push(tab)
  }
  const tabs = readTabsSnapshot(taskId)?.tabs ?? []
  return ids.map((tab) => {
    const sessionId = (tabs.find((t) => t.id === tab) as EngineTab | undefined)?.sessionId
    return sessionId ? { tab, sessionId } : { tab }
  })
}

export interface RespawnTaskContext {
  readonly id: string
  readonly kind?: string
  readonly repo?: string
  readonly vendor?: VendorId
  readonly command?: string
  readonly modelEffort?: string
  readonly model?: string
  readonly profile?: string
  readonly repos?: readonly TaskRepoView[]
}

export function tabEngineBase(task: RespawnTaskContext, tab: EngineTab): readonly string[] {
  return engineLaunchArgv(
    pinnedTabSpec(tab, task) ?? {
      command: task.command,
      vendor: task.vendor,
      effort: task.modelEffort,
      model: task.model,
    },
  )
}

const savedEngineTab = (taskId: string, tabId: string): EngineTab | undefined =>
  readTabsSnapshot(taskId)?.tabs.find((t): t is EngineTab => t.id === tabId && t.kind === "engine")

export const savedTabEngine = (task: RespawnTaskContext, tabId: string): readonly string[] =>
  tabEngineBase(task, savedEngineTab(task.id, tabId) ?? ({ id: tabId, kind: "engine" } as EngineTab))

export async function restoredTabLaunch(
  task: RespawnTaskContext,
  tabId: string,
  worktreePath: string,
  shell: string,
  gateway?: GatewayEndpointEnv,
): Promise<EngineSessionLaunch | null> {
  const saved = savedEngineTab(task.id, tabId)
  if (!saved) return null
  const tab = await tabForResume(saved, task.vendor, worktreePath)
  return buildEngineSessionLaunch({
    task: {
      id: task.id,
      kind: task.kind === "task" ? "task" : "dir",
      vendor: tab.vendor ?? task.vendor,
      ...(task.profile && (!tab.vendor || tab.vendor === task.vendor) ? { profile: task.profile } : {}),
      repo: task.repo,
      repos: task.repos,
    },
    worktreePath,
    shell,
    argv: engineTabArgv(tab, tabEngineBase(task, tab), false, task.vendor),
    promptIntent: { kind: "none" },
    tabId,
    ...(gateway ? { gateway } : {}),
  })
}
