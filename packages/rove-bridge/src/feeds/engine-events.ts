import type { EngineEventPayload } from "@sma1lboy/rove-daemon/daemon/contracts/channels.ts"

type EngineEventPush = EngineEventPayload

export class EngineEventFeed {
  private readonly listeners = new Set<(event: EngineEventPush) => void>()

  push(event: EngineEventPayload | null | undefined): void {
    if (!event || typeof event.taskId !== "string" || typeof event.kind !== "string" || typeof event.at !== "number")
      return
    for (const listener of this.listeners) listener(event)
  }

  subscribe(listener: (event: EngineEventPush) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
