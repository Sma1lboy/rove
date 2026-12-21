import type { DispatchSnapshot } from "@sma1lboy/rove-daemon/daemon/stores/dispatch-ledger.ts"

interface DispatchClient {
  request(name: "dispatch.list"): Promise<unknown>
  on(name: "dispatch.snapshot", handler: (frame: { payload: unknown }) => void): () => void
}

function isSnapshot(value: unknown): value is DispatchSnapshot {
  return (
    !!value &&
    typeof value === "object" &&
    "rows" in value &&
    Array.isArray(value.rows) &&
    "rev" in value &&
    typeof value.rev === "number"
  )
}

export class DispatchFeed {
  private snapshot: DispatchSnapshot | null = null
  private readonly listeners = new Set<(snapshot: DispatchSnapshot) => void>()

  constructor(private readonly client: DispatchClient) {
    client.on("dispatch.snapshot", (frame) => this.accept(frame.payload, false))
  }

  current(): DispatchSnapshot | null {
    return this.snapshot
  }

  async resync(): Promise<void> {
    this.accept(await this.client.request("dispatch.list").catch(() => null), true)
  }

  subscribe(listener: (snapshot: DispatchSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private accept(value: unknown, whole: boolean): void {
    if (!isSnapshot(value)) return
    if (!whole && this.snapshot && value.rev <= this.snapshot.rev) return
    this.snapshot = value
    for (const listener of this.listeners) listener(value)
  }
}
