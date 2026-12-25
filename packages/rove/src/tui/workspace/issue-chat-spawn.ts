import { withPinnedSessionId } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import type { FirstPrompt } from "@sma1lboy/rove-core/engine/session/first-prompt.ts"
import { interactiveEngineCommand } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"

import { issueWorktreePrompt } from "@sma1lboy/rove-core/state/issues/issue-chat.ts"
import type { EnginePick } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { engineTabSpawnFor } from "@sma1lboy/rove-core/tabs/terminal-tab-argv.ts"
import {
  type EngineTab,
  type TabsState,
  initialTabs,
  setTabSpawned,
  tabPtyKey,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { Issue } from "@sma1lboy/rove-daemon/daemon/stores/issues-store.ts"
import { terminalDrawsKitty } from "../lib/terminal-graphics"
import { defaultShell } from "../panes/terminal/pty-types"

export interface IssueChatBackgroundSpawn {
  readonly ptyKey: string
  readonly command: readonly string[]
  readonly initialInput?: string
  readonly firstMessage?: FirstPrompt
  readonly engineBin?: string
  readonly engineVendor?: VendorId
  readonly tabsSnapshot: TabsState
}

export function buildIssueChatBackgroundSpawn(input: {
  issue: Issue
  taskId: string
  repoRoot: string
  worktreePath: string
  vendor: VendorId
  pins?: EnginePick
  api: string
  kind?: "task" | "dir"
  prompt?: string
  shell?: string
}): IssueChatBackgroundSpawn {
  const base = interactiveEngineCommand(input.vendor, input.pins?.modelEffort, input.pins?.model)
  const { sessionId } = withPinnedSessionId(base, input.vendor)
  const fresh = initialTabs()
  const tab: EngineTab = { ...(fresh.tabs[0] as EngineTab), sessionId }
  const state: TabsState = { ...fresh, tabs: [tab] }
  const spawn = engineTabSpawnFor(state, tab, base, {
    live: false,
    shell: input.shell ?? defaultShell(),
    prompt: input.prompt ?? issueWorktreePrompt(input.issue, input.api),
    task: { id: input.taskId, kind: input.kind ?? "task", vendor: input.vendor, repo: input.repoRoot },
    worktreePath: input.worktreePath,
    inlineImages: terminalDrawsKitty(),
  })
  return {
    ptyKey: tabPtyKey(input.taskId, tab.id),
    command: spawn.command,
    initialInput: spawn.initialInput,
    firstMessage: spawn.firstMessage,
    engineBin: spawn.engineBin,
    engineVendor: spawn.engineVendor,
    tabsSnapshot: setTabSpawned(state, tab.id, true),
  }
}

export function buildIssueTabSpawn(input: {
  taskId: string
  repoRoot: string
  worktreePath: string
  tab: EngineTab
  vendor: VendorId
  prompt: string
  shell?: string
}): {
  readonly ptyKey: string
  readonly command: readonly string[]
  readonly firstMessage?: FirstPrompt
  readonly engineBin?: string
  readonly engineVendor?: VendorId
} {
  const base = interactiveEngineCommand(input.vendor)
  const fresh: EngineTab = { ...input.tab, spawned: false }
  const synthetic: TabsState = { tabs: [fresh], activeId: fresh.id, nextOrdinal: fresh.ordinal + 1 }
  const spawn = engineTabSpawnFor(synthetic, fresh, base, {
    live: false,
    shell: input.shell ?? defaultShell(),
    prompt: input.prompt,
    task: { id: input.taskId, kind: "dir", vendor: input.vendor, repo: input.repoRoot },
    worktreePath: input.worktreePath,
    inlineImages: terminalDrawsKitty(),
  })
  return {
    ptyKey: tabPtyKey(input.taskId, fresh.id),
    command: spawn.command,
    firstMessage: spawn.firstMessage,
    engineBin: spawn.engineBin,
    engineVendor: spawn.engineVendor,
  }
}
