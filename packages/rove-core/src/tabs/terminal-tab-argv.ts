import {
  type EngineLaunchSpec,
  type EnginePinSource,
  engineForkArgv,
  engineResumeArgv,
  inheritedPins,
  withPinnedSessionId,
} from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { protocolEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { trustEngineWorktree } from "@sma1lboy/rove-core/engine/core/trust-worktree.ts"
import {
  type EngineSessionLaunchTask,
  type EngineSessionProtocolGates,
  buildEngineSessionLaunch,
} from "@sma1lboy/rove-core/engine/session/session-launch.ts"

import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { TabSpawn } from "./terminal-tab-spawn"
import type { EngineTab, TabsState, TerminalTab } from "./terminal-tabs-core"

export function pinnedTabSpec(tab: EngineTab, task: EnginePinSource): EngineLaunchSpec | null {
  if (!tab.engineCommand && !tab.vendor) return null
  const pins = inheritedPins(task, { vendor: tab.vendor, command: tab.engineCommand })
  return {
    command: tab.engineCommand,
    vendor: tab.vendor ?? task.vendor,
    effort: tab.modelEffort ?? pins.modelEffort,
    model: tab.model ?? pins.model,
  }
}

export async function tabForResume(tab: EngineTab, vendor: VendorId | undefined, worktree: string): Promise<EngineTab> {
  if (!tab.sessionId) return tab
  const reader = protocolEntry(tab.vendor ?? vendor).history
  const root = await reader.subagentRootId?.(tab.sessionId, worktree).catch(() => null)
  return root ? { ...tab, sessionId: root, spawned: true } : tab
}

export function engineTabArgv(
  tab: EngineTab,
  base: readonly string[],
  live: boolean,
  fallbackVendor?: VendorId,
): readonly string[] {
  if (tab.forkFrom && !tab.spawned && !live) {
    const forked = tab.vendor ? engineForkArgv(base, tab.vendor, tab.forkFrom, tab.sessionId ?? null) : null
    if (forked) return forked
  }
  if (!tab.sessionId) return base
  const vendor = tab.vendor ?? fallbackVendor
  if (tab.spawned && !live) return engineResumeArgv(base, vendor, tab.sessionId) ?? base
  return withPinnedSessionId(base, vendor, () => tab.sessionId as string).argv
}

export function engineTabSpawnFor(
  state: TabsState,
  tab: EngineTab,
  base: readonly string[],
  opts: {
    live: boolean
    shell: string
    prompt?: string
    task: EngineSessionLaunchTask
    worktreePath: string
    protocolGates?: EngineSessionProtocolGates
  },
): TabSpawn {
  const { live, shell, prompt } = opts
  const firstEngine = state.tabs.find((t) => t.kind === "engine")
  const fresh = !tab.spawned && !live
  const tabPrompt = fresh ? tab.initialPrompt?.trim() : undefined
  const wantsPrompt = !!prompt && tab.id === firstEngine?.id && fresh
  const isFreshFirstEngine = tab.id === firstEngine?.id && fresh
  const promptIntent = tabPrompt
    ? ({ kind: "explicit", prompt: tabPrompt } as const)
    : wantsPrompt
      ? ({ kind: "new-task", prompt } as const)
      : isFreshFirstEngine
        ? ({ kind: "repo-init" } as const)
        : ({ kind: "none" } as const)
  const ref = tab.ptyTask
  const vendor = tab.vendor ?? opts.task.vendor
  const { profile, ...rest } = opts.task
  const task = { ...rest, vendor, ...(profile && vendor === opts.task.vendor ? { profile } : {}) }
  trustEngineWorktree(vendor, ref?.worktree ?? opts.worktreePath)
  const launch = buildEngineSessionLaunch({
    task: ref ? { ...task, id: ref.id, kind: undefined } : task,
    worktreePath: ref?.worktree ?? opts.worktreePath,
    shell,
    argv: engineTabArgv(tab, base, live, opts.task.vendor),
    promptIntent,
    protocolGates: opts.protocolGates,
    tabId: ref ? (ref.tabId ?? "tab-1") : tab.id,
  })
  return {
    command: launch.command,
    ...(launch.firstMessage
      ? { firstMessage: launch.firstMessage, engineBin: base[0], engineVendor: vendor }
      : {}),
  }
}

export type TabExitAction = "close" | "resume"

export function tabExitAction(tab: TerminalTab, deadOnAttach: boolean, resumeTried: boolean): TabExitAction {
  if (tab.kind === "engine" && deadOnAttach && !!tab.sessionId && tab.spawned && !resumeTried) return "resume"
  return "close"
}

export function canReopenClosedTab(tab: TerminalTab, fallbackVendor?: VendorId): tab is EngineTab {
  if (tab.kind !== "engine" || !tab.spawned || !tab.sessionId || tab.ptyTask) return false
  return engineResumeArgv([], tab.vendor ?? fallbackVendor, tab.sessionId) !== null
}
