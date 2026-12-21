import type { Unsubscribe } from "@sma1lboy/rove-core/orchestrator/core.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { SharedTabs, TabOp } from "@sma1lboy/rove-daemon/daemon/stores/tabs-ops.ts"
import type { TabsChangedPayload } from "@sma1lboy/rove-daemon/daemon/stores/tabs-store.ts"

export interface TabsApplyReply {
  readonly state: SharedTabs | null
  readonly rev: number
  readonly opened: readonly (string | null)[]
}

export interface TabsTransport {
  apply(taskId: string, ops: readonly TabOp[]): Promise<TabsApplyReply>
  list(): Promise<{ tasks: Record<string, SharedTabs>; rev: number }>
  reserve(taskId: string, count: number): Promise<{ from: number; to: number }>
  release(taskId: string, from: number, to: number): Promise<unknown>
  onChanged(listener: (event: TabsChangedPayload) => void): Unsubscribe
}

export class TabsChannel implements TabsTransport {
  private readonly listeners = new Set<(event: TabsChangedPayload) => void>()

  constructor(private readonly client: RoveDaemonClient) {}

  readonly emit = (event: TabsChangedPayload): void => {
    for (const listener of this.listeners) listener(event)
  }

  readonly onChanged = (listener: (event: TabsChangedPayload) => void): Unsubscribe => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  readonly apply = (taskId: string, ops: readonly TabOp[]): Promise<TabsApplyReply> =>
    this.client.request<TabsApplyReply>("tabs.apply", { taskId, ops })

  readonly list = (): Promise<{ tasks: Record<string, SharedTabs>; rev: number }> =>
    this.client.request<{ tasks: Record<string, SharedTabs>; rev: number }>("tabs.list")

  readonly reserve = (taskId: string, count: number): Promise<{ from: number; to: number }> =>
    this.client.request<{ from: number; to: number }>("tabs.reserve", { taskId, count })

  readonly release = (taskId: string, from: number, to: number): Promise<unknown> =>
    this.client.request("tabs.release", { taskId, from, to })
}
