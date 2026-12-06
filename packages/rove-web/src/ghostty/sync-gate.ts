export const SYNC_OUTPUT_TIMEOUT_MS = 1000
export const HIDE_CURSOR_GRACE_MS = 40

type TimerHandle = ReturnType<typeof setTimeout>

export interface SyncGateTimers {
  readonly setTimeout: (fn: () => void, ms: number) => TimerHandle
  readonly clearTimeout: (id: TimerHandle) => void
}

const DEFAULT_TIMERS: SyncGateTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
}

export class SyncOutputGate {
  private syncTimer: TimerHandle | null = null
  private hideTimer: TimerHandle | null = null
  private syncActive = false
  private cursorHidden = false
  private hideHolding = false
  private escState = 0
  private csiPrivate = false
  private csiParam = 0
  private csiParams: number[] = []

  constructor(
    private readonly onFlush: (forced: boolean) => void,
    private readonly timers: SyncGateTimers = DEFAULT_TIMERS,
  ) {}

  get holding(): boolean {
    return this.syncActive || this.hideHolding
  }

  observeWrite(bytes: Uint8Array, synchronizedOutputMode: boolean): boolean {
    const wasHidden = this.cursorHidden
    this.scanCursorVisibility(bytes)
    this.syncActive = synchronizedOutputMode

    if (synchronizedOutputMode) {
      this.clearHideTimer()
      this.hideHolding = false
      if (this.syncTimer === null) {
        this.syncTimer = this.timers.setTimeout(() => {
          this.syncTimer = null
          this.syncActive = false
          this.onFlush(true)
        }, SYNC_OUTPUT_TIMEOUT_MS)
      }
      return true
    }

    this.clearSyncTimer()

    if (!wasHidden && this.cursorHidden) {
      this.hideHolding = true
      this.clearHideTimer()
      this.hideTimer = this.timers.setTimeout(() => {
        this.hideTimer = null
        if (!this.hideHolding) return
        this.hideHolding = false
        this.onFlush(false)
      }, HIDE_CURSOR_GRACE_MS)
      return true
    }

    if (this.hideHolding) {
      if (!this.cursorHidden) {
        this.clearHideTimer()
        this.hideHolding = false
        return false
      }
      return true
    }

    return false
  }

  shouldDeferFrame(synchronizedOutputMode: boolean): boolean {
    if (synchronizedOutputMode) {
      this.syncActive = true
      if (this.syncTimer === null) {
        this.syncTimer = this.timers.setTimeout(() => {
          this.syncTimer = null
          this.syncActive = false
          this.onFlush(true)
        }, SYNC_OUTPUT_TIMEOUT_MS)
      }
      return true
    }
    return this.hideHolding
  }

  noteRendered(): void {
    this.clearSyncTimer()
    this.clearHideTimer()
    this.syncActive = false
    this.hideHolding = false
  }

  dispose(): void {
    this.clearSyncTimer()
    this.clearHideTimer()
    this.syncActive = false
    this.hideHolding = false
  }

  private clearSyncTimer(): void {
    if (this.syncTimer !== null) {
      this.timers.clearTimeout(this.syncTimer)
      this.syncTimer = null
    }
  }

  private clearHideTimer(): void {
    if (this.hideTimer !== null) {
      this.timers.clearTimeout(this.hideTimer)
      this.hideTimer = null
    }
  }

  private scanCursorVisibility(bytes: Uint8Array): void {
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i]!
      if (this.escState === 0) {
        if (b === 0x1b) this.escState = 1
        continue
      }
      if (this.escState === 1) {
        if (b === 0x5b) {
          this.escState = 2
          this.csiPrivate = false
          this.csiParam = 0
          this.csiParams = []
        } else {
          if (b === 0x63) this.cursorHidden = false
          this.escState = b === 0x1b ? 1 : 0
        }
        continue
      }
      if (b === 0x3f && this.csiParams.length === 0 && this.csiParam === 0 && !this.csiPrivate) {
        this.csiPrivate = true
      } else if (b >= 0x30 && b <= 0x39) {
        this.csiParam = this.csiParam * 10 + (b - 0x30)
      } else if (b === 0x3b) {
        this.csiParams.push(this.csiParam)
        this.csiParam = 0
      } else if (b >= 0x40 && b <= 0x7e) {
        if (this.csiPrivate && (b === 0x6c || b === 0x68)) {
          this.csiParams.push(this.csiParam)
          if (this.csiParams.includes(25)) this.cursorHidden = b === 0x6c
        }
        this.escState = 0
      } else if (b === 0x1b) {
        this.escState = 1
      } else if (b < 0x20 || b > 0x3f) {
        this.escState = 0
      }
    }
  }
}
