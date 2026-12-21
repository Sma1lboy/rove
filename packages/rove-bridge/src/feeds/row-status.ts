import type { RowStatusPayload } from "@sma1lboy/rove-daemon/daemon/stores/row-status-store.ts"
import type { TaskStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import type { ViewingFields } from "../transport/protocol.ts"

export interface StatusClient {
  request(name: "status.list" | "ui.viewing" | "activity.answered", payload?: unknown): Promise<unknown>
  on(name: "row.status", handler: (frame: { payload: unknown }) => void): () => void
}

export type RowStatuses = Readonly<Record<string, TaskStatus>>

function isPayload(value: unknown): value is RowStatusPayload {
  return (
    !!value &&
    typeof value === "object" &&
    "tasks" in value &&
    !!value.tasks &&
    typeof value.tasks === "object" &&
    "rev" in value &&
    typeof value.rev === "number"
  )
}

export class RowStatusFeed {
  private statuses: RowStatuses | null = null
  private rev = -1
  private readonly viewing = new Map<string, { taskId: string; tabId: string | null; fields: ViewingFields }>()
  private readonly listeners = new Set<() => void>()

  constructor(private readonly client: StatusClient) {
    client.on("row.status", (frame) => this.accept(frame.payload, false))
  }

  current(): RowStatuses | null {
    return this.statuses
  }

  async resync(): Promise<void> {
    this.accept(await this.client.request("status.list"), true)
    for (const [viewer, view] of this.viewing) this.sendViewing(viewer, view.taskId, view.tabId, view.fields)
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  setViewing(viewer: string, taskId: string | null, tabId: string | null, fields: ViewingFields = {}): void {
    const known = this.viewing.get(viewer)
    if (taskId === null) {
      if (!this.viewing.delete(viewer)) return
    } else {
      if (known?.taskId === taskId && known.tabId === tabId && JSON.stringify(known.fields) === JSON.stringify(fields))
        return
      this.viewing.set(viewer, { taskId, tabId, fields })
    }
    this.sendViewing(viewer, taskId, tabId, fields)
  }

  noteInput(stream: string, data: string): void {
    if (!(data === "\r" || data.endsWith("\r"))) return
    const [taskId, tabId] = stream.split("::")
    if (!taskId || !tabId) return
    if (this.statuses?.[taskId]?.tabs[tabId]?.kind !== "needs-input") return
    this.client.request("activity.answered", { taskId, tabId }).catch(() => {})
  }

  private sendViewing(viewer: string, taskId: string | null, tabId: string | null, fields: ViewingFields): void {
    const extra = taskId !== null ? { ...(tabId ? { tabId } : {}), ...fields } : {}
    this.client.request("ui.viewing", { viewer, taskId, ...extra }).catch(() => {})
  }

  private accept(payload: unknown, reset: boolean): void {
    if (!isPayload(payload) || (!reset && payload.rev <= this.rev)) return
    this.rev = payload.rev
    this.statuses = payload.tasks
    for (const listener of this.listeners) listener()
  }
}
