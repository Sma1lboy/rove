export type PromptResult =
  | { readonly value: string }
  | { readonly cancelled: true; readonly reason: "cancelled" | "timeout" | "no-gui" }

type Pending = {
  readonly resolve: (result: PromptResult) => void
  readonly timer: ReturnType<typeof setTimeout>
}

export class PromptBroker {
  private readonly pending = new Map<string, Pending>()

  create(promptId: string, timeoutMs: number): Promise<PromptResult> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(promptId)
        resolve({ cancelled: true, reason: "timeout" })
      }, timeoutMs)
      this.pending.set(promptId, { resolve, timer })
    })
  }

  settle(promptId: string, result: PromptResult): boolean {
    const entry = this.pending.get(promptId)
    if (!entry) return false
    this.pending.delete(promptId)
    clearTimeout(entry.timer)
    entry.resolve(result)
    return true
  }

  clear(): void {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer)
      entry.resolve({ cancelled: true, reason: "cancelled" })
      this.pending.delete(id)
    }
  }
}
