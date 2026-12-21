import type { TabsTransport } from "@sma1lboy/rove-client/client/remote-orchestrator-tabs.ts"
import type { TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { SharedTabs } from "@sma1lboy/rove-daemon/daemon/stores/tabs-ops.ts"
import { type TabsChangedPayload, TabsStore } from "@sma1lboy/rove-daemon/daemon/stores/tabs-store.ts"
import { attachTabsTransport } from "../../src/tui-react/workspace/tabs/tabs-sync"

export interface TabsSyncDaemon {
  readonly store: TabsStore
  tabs(taskId: string): TabsState | undefined
  detach(): void
}

export const flushTabs = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

export async function untilDaemon(ready: () => boolean, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!ready() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20))
}

const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

export async function attachTabsDaemon(seed: Readonly<Record<string, SharedTabs>> = {}): Promise<TabsSyncDaemon> {
  const listeners = new Set<(event: TabsChangedPayload) => void>()
  const store = new TabsStore({ load: () => wire({ ...seed }), save: () => {} }, {
    publish: (channel: string, payload: unknown) => {
      if (channel !== "tabs.changed") return
      for (const listener of listeners) listener(wire(payload as TabsChangedPayload))
    },
  } as never)
  store.init()
  const transport: TabsTransport = {
    apply: async (taskId, ops) => wire(store.apply(taskId, ops)),
    list: async () => wire(store.list()),
    reserve: async (taskId, count) => store.reserve(taskId, count),
    release: async (taskId, from, to) => store.release(taskId, from, to),
    onChanged: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  const detach = attachTabsTransport(transport)
  await flushTabs()
  return {
    store,
    tabs: (taskId) => (store.get(taskId).state ?? undefined) as TabsState | undefined,
    detach,
  }
}
