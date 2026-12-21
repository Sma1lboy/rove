import { engineTitleTurnHint } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"

const INTERRUPT_CONFIRM_MS = 2500

export interface InterruptObservation {
  readonly rawTitle: string | undefined
  readonly vendor: VendorId | undefined
  readonly hookRunning: boolean
}

export interface InterruptObserverOptions {
  readonly confirm: (tabId: string) => boolean
  readonly report: (tabId: string) => void
  readonly confirmMs?: number
}

function disagrees(obs: InterruptObservation): boolean {
  if (!obs.hookRunning || !obs.vendor || obs.rawTitle === undefined) return false
  return engineTitleTurnHint(obs.vendor, obs.rawTitle) === "rest"
}

export class InterruptObserver {
  private readonly pending = new Map<string, ReturnType<typeof setTimeout>>()

  constructor(private readonly opts: InterruptObserverOptions) {}

  observe(tabId: string, obs: InterruptObservation): void {
    if (disagrees(obs)) {
      if (this.pending.has(tabId)) return
      const timer = setTimeout(() => {
        this.pending.delete(tabId)
        if (this.opts.confirm(tabId)) this.opts.report(tabId)
      }, this.opts.confirmMs ?? INTERRUPT_CONFIRM_MS)
      timer.unref?.()
      this.pending.set(tabId, timer)
      return
    }
    this.disarm(tabId)
  }

  private disarm(tabId: string): void {
    const timer = this.pending.get(tabId)
    if (timer === undefined) return
    clearTimeout(timer)
    this.pending.delete(tabId)
  }

  dispose(): void {
    for (const timer of this.pending.values()) clearTimeout(timer)
    this.pending.clear()
  }
}
