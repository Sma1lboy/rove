const TABS_PREFIX = "terminalTabs."

export class TabFeed {
  private latest: Map<string, string>
  private readonly listeners = new Set<(taskIds: readonly string[]) => void>()

  constructor(private readonly read: () => Record<string, unknown>) {
    this.latest = this.snapshots()
  }

  check(): void {
    const next = this.snapshots()
    const changed = new Set<string>()
    for (const [id, json] of next) if (this.latest.get(id) !== json) changed.add(id)
    for (const id of this.latest.keys()) if (!next.has(id)) changed.add(id)
    this.latest = next
    if (changed.size === 0) return
    this.notify([...changed])
  }

  notify(taskIds: readonly string[]): void {
    for (const listener of this.listeners) listener(taskIds)
  }

  followRemote(live: { get(): { tabs: ReadonlyMap<string, number> }; subscribe(listener: () => void): unknown }): void {
    let seen = live.get().tabs
    live.subscribe(() => {
      const next = live.get().tabs
      const changed = [...next].filter(([id, rev]) => seen.get(id) !== rev).map(([id]) => id)
      seen = next
      if (changed.length > 0) this.notify(changed)
    })
  }

  subscribe(listener: (taskIds: readonly string[]) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private snapshots(): Map<string, string> {
    const out = new Map<string, string>()
    for (const [key, value] of Object.entries(this.read())) {
      if (key.startsWith(TABS_PREFIX)) out.set(key.slice(TABS_PREFIX.length), JSON.stringify(value))
    }
    return out
  }
}
