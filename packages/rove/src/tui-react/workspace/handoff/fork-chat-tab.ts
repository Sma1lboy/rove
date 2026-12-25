import { engineLaunchArgv, withPinnedSessionId } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import type { EnginePick } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import {
  type EngineTab,
  type TabsState,
  type TerminalTab,
  addTab,
  initialTabs,
  setTabEngineCommand,
  setTabForkFrom,
  setTabInitialPrompt,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"

function pinTab(state: TabsState, tabId: string, pins: EnginePick): TabsState {
  return {
    ...state,
    tabs: state.tabs.map((tab): TerminalTab => (tab.id === tabId && tab.kind === "engine" ? { ...tab, ...pins } : tab)),
  }
}

export function addForkTab(
  state: TabsState,
  pick: VendorId,
  protocol: VendorId,
  sourceSessionId: string,
  pins: EnginePick = {},
): TabsState {
  const added = addTab(state, protocol)
  const next = pinTab(added, added.activeId, pins)
  const launched = pick === protocol ? next : setTabEngineCommand(next, next.activeId, pick)
  return setTabForkFrom(launched, launched.activeId, sourceSessionId)
}

export function addHandoffTab(
  state: TabsState,
  vendor: VendorId,
  prompt: string,
  pins: EnginePick = {},
): TabsState {
  const next = addTab(state, vendor)
  return setTabInitialPrompt(pinTab(next, next.activeId, pins), next.activeId, prompt)
}

export function replaceTabWithHandoff(
  state: TabsState,
  tabId: string,
  vendor: VendorId,
  prompt: string,
  pins: EnginePick = {},
): TabsState {
  return {
    ...state,
    activeId: tabId,
    tabs: state.tabs.map((tab): TerminalTab => {
      if (tab.id !== tabId || tab.kind !== "engine") return tab
      const { sessionId, spawned, forkFrom, engineCommand, liveVendor, lastTitle, autoTitle, ...rest } = tab
      const { model, modelEffort, ...kept } = rest
      return { ...kept, vendor, initialPrompt: prompt, ...pins }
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

export function engineStarted(state: TabsState, isLive: (tab: EngineTab) => boolean): boolean {
  const engines = state.tabs.filter((tab): tab is EngineTab => tab.kind === "engine")
  return engines.some((tab) => tab.spawned) || (engines[0] !== undefined && isLive(engines[0]))
}

export function unstartedEngineTab(state: TabsState, isLive: (tab: EngineTab) => boolean): EngineTab | undefined {
  if (engineStarted(state, isLive)) return undefined
  return state.tabs.find((tab): tab is EngineTab => tab.kind === "engine")
}

export function retargetUnstartedEngine(state: TabsState, tabId: string, vendor: VendorId): TabsState {
  const { sessionId } = withPinnedSessionId(engineLaunchArgv({ vendor }), vendor)
  return {
    ...state,
    activeId: tabId,
    tabs: state.tabs.map((tab): TerminalTab => {
      if (tab.id !== tabId || tab.kind !== "engine") return tab
      const { engineCommand, model, modelEffort, ...kept } = tab
      return { ...kept, vendor, sessionId }
    }),
  }
}
