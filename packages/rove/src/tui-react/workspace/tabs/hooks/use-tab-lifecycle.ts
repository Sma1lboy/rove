import { discoverSessionId, engineSessionExists } from "@/engine/session-discovery"
import { deriveTitleFromSessionId } from "@/monitor/auto-title"
import { protocolSpec } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { engineSessionIdFromTitle } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { TranscriptOrigin } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import { tabForResume } from "@sma1lboy/rove-core/tabs/terminal-tab-argv.ts"
import { leftSessions } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import {
  type EngineTab,
  type TabsState,
  setTabAutoTitle,
  setTabSessionId,
  setTabSpawned,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { useEffect, useState } from "react"

const NAMING_POLL_MS = 5000

function claimedIds(io: TabLifecycleIO): Set<string> {
  return new Set(
    io.stateRef.current.tabs.flatMap((t) =>
      t.kind === "engine" ? [...(t.sessionId ? [t.sessionId] : []), ...leftSessions(t)] : [],
    ),
  )
}

export interface TabLifecycleIO {
  readonly stateRef: { readonly current: TabsState }
  readonly propsRef: {
    readonly current: { readonly vendor: VendorId; readonly worktree: string; readonly origin?: TranscriptOrigin }
  }
  readonly update: (next: TabsState) => void
}

export function useTabHydration(rehydrated: boolean, io: TabLifecycleIO): boolean {
  const [hydrating, setHydrating] = useState(rehydrated)
  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-once verification pass; reads propsRef/stateRef for freshness.
  useEffect(() => {
    if (!rehydrated) return
    let cancelled = false
    void (async () => {
      try {
        const engines = io.stateRef.current.tabs.filter((tab): tab is EngineTab => tab.kind === "engine")
        const worktree = io.propsRef.current.worktree
        const vendorOfTab = (tab: EngineTab): VendorId => tab.vendor ?? io.propsRef.current.vendor

        for (const tab of engines) {
          const vendor = vendorOfTab(tab)
          if (tab.sessionId) {
            const exists = await engineSessionExists(vendor, worktree, tab.sessionId)
            const held = exists ? tab : await tabForResume(tab, vendor, worktree)
            if (cancelled) return
            const current = io.stateRef.current.tabs.find((t) => t.id === tab.id)
            if (current?.kind !== "engine" || current.sessionId !== tab.sessionId) continue
            if (held.sessionId && held.sessionId !== tab.sessionId) {
              io.update(setTabSpawned(setTabSessionId(io.stateRef.current, tab.id, held.sessionId), tab.id, true))
              continue
            }
            io.update(setTabSpawned(io.stateRef.current, tab.id, exists))
            if (exists || protocolSpec(vendor).sessionIdentity?.pinFlag) continue
          }
          const current = io.stateRef.current.tabs.find((t) => t.id === tab.id)
          if (current?.kind !== "engine" || current.sessionId !== tab.sessionId) continue
          const found = await discoverSessionId(
            vendor,
            worktree,
            claimedIds(io),
            io.propsRef.current.origin,
            tab.id,
            tab.sessionId,
          )
          if (cancelled) return
          if (!found || io.stateRef.current.tabs.find((t) => t.id === tab.id) !== current) continue
          io.update(setTabSpawned(setTabSessionId(io.stateRef.current, tab.id, found), tab.id, true))
        }
      } finally {
        if (!cancelled) setHydrating(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])
  return hydrating
}

export function useTabNaming(io: TabLifecycleIO): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-once interval; reads propsRef/stateRef for freshness.
  useEffect(() => {
    let namingBusy = false
    let cancelled = false
    const vendorOf = (tab: EngineTab): VendorId => tab.vendor ?? io.propsRef.current.vendor
    const namingSessionId = (tab: EngineTab): string | null =>
      tab.sessionId ?? engineSessionIdFromTitle(vendorOf(tab), tab.lastTitle ?? "")
    const timer = setInterval(() => {
      if (namingBusy) return
      const undiscovered = io.stateRef.current.tabs.filter(
        (tab): tab is EngineTab => tab.kind === "engine" && !namingSessionId(tab),
      )
      const candidates = io.stateRef.current.tabs.filter(
        (tab): tab is EngineTab =>
          tab.kind === "engine" && !!namingSessionId(tab) && (!tab.spawned || (!tab.title && !tab.autoTitle)),
      )
      if (candidates.length === 0 && undiscovered.length === 0) return
      namingBusy = true
      void (async () => {
        try {
          for (const tab of undiscovered) {
            const found = await discoverSessionId(
              vendorOf(tab),
              io.propsRef.current.worktree,
              claimedIds(io),
              io.propsRef.current.origin,
              tab.id,
            )
            if (cancelled) return
            if (!found || io.stateRef.current.tabs.find((t) => t.id === tab.id) !== tab) continue
            io.update(setTabSpawned(setTabSessionId(io.stateRef.current, tab.id, found), tab.id, true))
          }
          for (const tab of candidates) {
            const sessionId = namingSessionId(tab)
            if (!sessionId) continue
            const title = await deriveTitleFromSessionId(vendorOf(tab), sessionId)
            if (cancelled) return
            if (!title) continue
            let next = setTabSpawned(io.stateRef.current, tab.id, true)
            if (!tab.title && !tab.autoTitle) next = setTabAutoTitle(next, tab.id, title)
            io.update(next)
          }
        } finally {
          namingBusy = false
        }
      })()
    }, NAMING_POLL_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [])
}
