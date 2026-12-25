import type { Unsubscribe } from "@sma1lboy/rove-core/orchestrator/core.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { RowStatusPayload } from "@sma1lboy/rove-daemon/daemon/stores/row-status-store.ts"

export interface RowStatusTransport {
  list(): Promise<RowStatusPayload>
  viewing(taskId: string | null, tabId?: string | null): Promise<unknown>
  answered(taskId: string, tabId: string): Promise<unknown>
  ownerActive(): Promise<unknown>
  onChanged(listener: (payload: RowStatusPayload) => void): Unsubscribe
}

export class RowStatusChannel implements RowStatusTransport {
  private readonly listeners = new Set<(payload: RowStatusPayload) => void>()

  constructor(private readonly client: RoveDaemonClient) {}

  readonly emit = (payload: RowStatusPayload): void => {
    for (const listener of this.listeners) listener(payload)
  }

  readonly onChanged = (listener: (payload: RowStatusPayload) => void): Unsubscribe => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  readonly list = (): Promise<RowStatusPayload> => this.client.request<RowStatusPayload>("status.list")

  readonly viewing = (taskId: string | null, tabId?: string | null): Promise<unknown> =>
    this.client.request("ui.viewing", taskId === null ? { taskId: null } : { taskId, ...(tabId ? { tabId } : {}) })

  readonly answered = (taskId: string, tabId: string): Promise<unknown> =>
    this.client.request("activity.answered", { taskId, tabId })

  readonly ownerActive = (): Promise<unknown> => this.client.request("owner.active")
}
