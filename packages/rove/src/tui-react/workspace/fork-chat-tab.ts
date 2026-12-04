import { engineLaunchArgv, withPinnedSessionId } from "@sma1lboy/rove-core/engine/engine-presets.ts"
import {
  type TabsState,
  type TerminalTab,
  addTab,
  initialTabs,
  setTabEngineCommand,
  setTabForkFrom,
  setTabInitialPrompt,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"

export function addForkTab(state: TabsState, pick: VendorId, protocol: VendorId, sourceSessionId: string): TabsState {
  const next = addTab(state, protocol)
  const launched = pick === protocol ? next : setTabEngineCommand(next, next.activeId, pick)
  return setTabForkFrom(launched, launched.activeId, sourceSessionId)
}

export function addHandoffTab(state: TabsState, vendor: VendorId, prompt: string): TabsState {
  const next = addTab(state, vendor)
  return setTabInitialPrompt(next, next.activeId, prompt)
}

export function replaceTabWithHandoff(state: TabsState, tabId: string, vendor: VendorId, prompt: string): TabsState {
  return {
    ...state,
    activeId: tabId,
    tabs: state.tabs.map((tab): TerminalTab => {
      if (tab.id !== tabId || tab.kind !== "engine") return tab
      const { sessionId, spawned, forkFrom, engineCommand, liveVendor, lastTitle, autoTitle, ...kept } = tab
      return { ...kept, vendor, initialPrompt: prompt }
    }),
  }
}

export function forkFirstTab(pick: VendorId, protocol: VendorId, sourceSessionId: string): TabsState {
  const { sessionId } = withPinnedSessionId(engineLaunchArgv({ vendor: protocol }), protocol)
  const seed = initialTabs()
  return {
    ...seed,
    tabs: seed.tabs.map(
      (tab): TerminalTab =>
        tab.kind === "engine"
          ? {
              ...tab,
              vendor: protocol,
              ...(pick === protocol ? {} : { engineCommand: pick }),
              forkFrom: sourceSessionId,
              ...(sessionId ? { sessionId } : {}),
            }
          : tab,
    ),
  }
}
