import type { RowStatusPayload } from "@sma1lboy/rove-daemon/daemon/stores/row-status-store.ts"
import type { TabStatus, TaskStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import type { ViewingFields } from "../transport/protocol.ts"

export interface StatusClient {
  request(name: "status.list" | "ui.viewing" | "activity.answered", payload?: unknown): Promise<unknown>
  on(name: "row.status", handler: (frame: { payload: unknown }) => void): () => void
}

export interface FarStatus {
  machineOf(taskId: string): string | undefined
  tabStatus(taskId: string, tabId: string): Pick<TabStatus, "kind" | "pane"> | undefined
  request(alias: string, name: "ui.viewing" | "activity.answered", payload: unknown): Promise<unknown>
  onOnline(listener: (alias: string) => void): () => void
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

  constructor(
    private readonly client: StatusClient,
    private readonly far?: FarStatus,
  ) {
    client.on("row.status", (frame) => this.accept(frame.payload, false))
    far?.onOnline((alias) => {
      for (const [viewer, view] of this.viewing)
        if (far.machineOf(view.taskId) === alias) this.sendViewing(viewer, view.taskId, view.tabId, view.fields)
    })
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
    const left = known && this.far?.machineOf(known.taskId)
    if (taskId === null) {
      if (!this.viewing.delete(viewer)) return
      this.sendViewing(viewer, null, null, fields, left)
    } else {
      if (known?.taskId === taskId && known.tabId === tabId && JSON.stringify(known.fields) === JSON.stringify(fields))
        return
      this.viewing.set(viewer, { taskId, tabId, fields })
      if (known && left !== this.far?.machineOf(taskId)) this.sendViewing(viewer, null, null, fields, left)
      this.sendViewing(viewer, taskId, tabId, fields)
    }
  }

  noteInput(stream: string, data: string): void {
    if (!(data === "\r" || data.endsWith("\r"))) return
    const [taskId, tabId, leaf] = stream.split("::")
    if (!taskId || !tabId) return
    const alias = this.far?.machineOf(taskId)
    const status = alias ? this.far?.tabStatus(taskId, tabId) : this.statuses?.[taskId]?.tabs[tabId]
    if (status?.kind !== "needs-input" || (status.pane && status.pane !== leaf)) return
    this.send(alias, "activity.answered", { taskId, tabId: status.pane ? `${tabId}::${status.pane}` : tabId })
  }

  private send(alias: string | undefined, name: "ui.viewing" | "activity.answered", payload: unknown): void {
    const sent = alias ? this.far?.request(alias, name, payload) : this.client.request(name, payload)
    sent?.catch(() => {})
  }

  private sendViewing(
    viewer: string,
    taskId: string | null,
    tabId: string | null,
    fields: ViewingFields,
    alias = taskId === null ? undefined : this.far?.machineOf(taskId),
  ): void {
    const { nativeBrowser: _, ...seen } = fields
    const shown = alias === undefined ? fields : { ...seen, local: false }
    const extra = taskId !== null ? { ...(tabId ? { tabId } : {}), ...shown } : {}
    this.send(alias, "ui.viewing", { viewer, taskId, ...extra })
  }

  private accept(payload: unknown, reset: boolean): void {
    if (!isPayload(payload) || (!reset && payload.rev <= this.rev)) return
    this.rev = payload.rev
    this.statuses = payload.tasks
    for (const listener of this.listeners) listener()
  }
}
