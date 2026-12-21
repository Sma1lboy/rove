import type { ChannelPayloads } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { STALE_NOTICE_MS } from "./notices.ts"

export type PanelShowPayload = ChannelPayloads["panel.show"]

const VIEWS: readonly string[] = ["browser", "files", "diff"]

export class PanelFeed {
  private readonly listeners = new Set<(panel: PanelShowPayload) => void>()
  private lastKey = ""
  private lastAt = 0

  constructor(private readonly now: () => number = Date.now) {}

  push(panel: PanelShowPayload | null | undefined): void {
    if (!panel || typeof panel.taskId !== "string" || typeof panel.at !== "number" || !VIEWS.includes(panel.view))
      return
    const { taskId, view, url, path, reload, at } = panel
    const key = JSON.stringify([at, taskId, view, url, path, reload])
    if (at < this.lastAt || key === this.lastKey) return
    this.lastAt = at
    this.lastKey = key
    if (this.now() - at > STALE_NOTICE_MS) return
    const clean: PanelShowPayload = {
      taskId,
      view,
      at,
      ...(typeof url === "string" ? { url } : {}),
      ...(typeof path === "string" ? { path } : {}),
      ...(reload === true ? { reload } : {}),
    }
    for (const listener of this.listeners) listener(clean)
  }

  subscribe(listener: (panel: PanelShowPayload) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
