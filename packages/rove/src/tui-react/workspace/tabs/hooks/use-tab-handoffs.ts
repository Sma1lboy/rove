import type { TabSpawn } from "@sma1lboy/rove-core/tabs/terminal-tab-spawn.ts"
import {
  type EngineTab,
  type TabsState,
  findEditorTab,
  openContentTab,
  openEditorTab,
  tabPtyKey,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { useEffect } from "react"
import { getDefaultPtyRegistry } from "../../../../tui/panes/terminal/registry"
import { releaseSplitLeaves } from "../TerminalSplit"

export interface TabHandoffIO {
  readonly stateRef: { readonly current: TabsState }
  readonly propsRef: {
    readonly current: {
      readonly taskId: string
      readonly worktree: string
      readonly onEditorTabReady?: (open: (command: readonly string[], label: string) => void) => void
      readonly onEngineSendReady?: (send: (text: string) => boolean) => void
      readonly onEnginePasteReady?: (paste: (text: string) => boolean) => void
      readonly onDiffTabReady?: (open: (relPath: string, label: string, base?: string) => void) => void
    }
  }
  readonly update: (next: TabsState) => void
  readonly engineTabSpawnRef: { readonly current: (tab: EngineTab) => TabSpawn }
  readonly bumpResetToken: () => void
}

type EnginePtyIO = Pick<TabHandoffIO, "stateRef" | "propsRef" | "engineTabSpawnRef">

function resolveEnginePty(io: EnginePtyIO): ReturnType<ReturnType<typeof getDefaultPtyRegistry>["get"]> | null {
  const { stateRef, propsRef, engineTabSpawnRef } = io
  const activeTab = stateRef.current.tabs.find((tab) => tab.id === stateRef.current.activeId)
  const target = activeTab?.kind === "engine" ? activeTab : stateRef.current.tabs.find((t) => t.kind === "engine")
  if (!target) return null
  const reg = getDefaultPtyRegistry()
  const key = tabPtyKey(propsRef.current.taskId, target.id)
  let pty = reg.get(key)
  if (!pty && target.kind === "engine") {
    try {
      pty = reg.acquire(key, propsRef.current.worktree, { ...engineTabSpawnRef.current(target) })
    } catch {
      return null
    }
  }
  if (!pty || pty.killed) return null
  return pty
}

export function buildEngineSend(io: EnginePtyIO): (text: string) => boolean {
  return (text) => {
    const pty = resolveEnginePty(io)
    if (!pty) return false
    pty.paste(text)
    pty.write("\r")
    return true
  }
}

export function buildEnginePaste(io: EnginePtyIO): (text: string) => boolean {
  return (text) => {
    const pty = resolveEnginePty(io)
    if (!pty) return false
    pty.paste(text)
    return true
  }
}

export function useTabHandoffs(io: TabHandoffIO): {
  sendToEngine: (text: string) => boolean
  pasteToEngine: (text: string) => boolean
} {
  const { stateRef, propsRef, update } = io
  const sendToEngine = buildEngineSend(io)
  const pasteToEngine = buildEnginePaste(io)

  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-once handoff; the callback reads propsRef/stateRef for freshness.
  useEffect(() => {
    propsRef.current.onEditorTabReady?.((command, label) => {
      const current = stateRef.current
      const existing = findEditorTab(current)
      if (existing) {
        const key = tabPtyKey(propsRef.current.taskId, existing.id)
        releaseSplitLeaves(key, existing.splitTree ?? null)
        getDefaultPtyRegistry().release(key)
      }
      update(openEditorTab(current, command, label))
      if (existing?.id === current.activeId) io.bumpResetToken()
    })
  }, [])

  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-once handoff; the callback reads propsRef/stateRef for freshness.
  useEffect(() => {
    propsRef.current.onDiffTabReady?.((relPath, label, base) => {
      update(openContentTab(stateRef.current, relPath, label, base))
    })
  }, [])

  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-once handoff; the callback reads propsRef/stateRef for freshness.
  useEffect(() => {
    propsRef.current.onEngineSendReady?.(sendToEngine)
  }, [])

  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-once handoff; same ref-freshness contract as onEngineSendReady above.
  useEffect(() => {
    propsRef.current.onEnginePasteReady?.(pasteToEngine)
  }, [])

  return { sendToEngine, pasteToEngine }
}
