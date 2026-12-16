type Pending = {
  readonly resolve: (closed: boolean) => void
  readonly timer: ReturnType<typeof setTimeout>
}

export class TabCloseBroker {
  private readonly pending = new Map<string, Pending>()

  create(requestId: string, timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId)
        resolve(false)
      }, timeoutMs)
      this.pending.set(requestId, { resolve, timer })
    })
  }

  settle(requestId: string, closed: boolean): boolean {
    const entry = this.pending.get(requestId)
    if (!entry) return false
    if (!closed) return true
    this.pending.delete(requestId)
    clearTimeout(entry.timer)
    entry.resolve(true)
    return true
  }

  clear(): void {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer)
      entry.resolve(false)
      this.pending.delete(id)
    }
  }
}
