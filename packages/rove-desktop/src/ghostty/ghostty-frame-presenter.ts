import { type BrowserWindow, sharedTexture } from "electron"
import type { GhosttyAddon } from "./ghostty-types"

interface PendingFrame {
  readonly ioSurface: Buffer
  readonly width: number
  readonly height: number
}

interface SurfaceFrameSlot {
  sending: boolean
  pending: PendingFrame | null
  destroyed: boolean
}

export class GhosttyFramePresenter {
  private readonly slots = new Map<string, SurfaceFrameSlot>()

  constructor(private readonly log: (message: string) => void) {}

  register(id: string): void {
    this.slots.set(id, { sending: false, pending: null, destroyed: false })
  }

  unregister(id: string, addon: GhosttyAddon | null): void {
    const slot = this.slots.get(id)
    if (!slot) return
    slot.destroyed = true
    if (slot.pending) {
      addon?.releaseIOSurface(slot.pending.ioSurface)
      slot.pending = null
    }
    this.slots.delete(id)
  }

  push(
    id: string,
    ioSurface: Buffer,
    width: number,
    height: number,
    addon: GhosttyAddon | null,
    win: BrowserWindow | null,
  ): void {
    const slot = this.slots.get(id)
    if (!addon || !slot || slot.destroyed || !win || win.isDestroyed()) {
      addon?.releaseIOSurface(ioSurface)
      return
    }
    if (slot.sending) {
      if (slot.pending) addon.releaseIOSurface(slot.pending.ioSurface)
      slot.pending = { ioSurface, width, height }
      return
    }
    this.send(id, slot, { ioSurface, width, height }, addon, win)
  }

  private send(id: string, slot: SurfaceFrameSlot, frame: PendingFrame, addon: GhosttyAddon, win: BrowserWindow): void {
    if (slot.destroyed || win.isDestroyed()) {
      addon.releaseIOSurface(frame.ioSurface)
      return
    }
    slot.sending = true
    let imported: ReturnType<typeof sharedTexture.importSharedTexture>
    try {
      imported = sharedTexture.importSharedTexture({
        textureInfo: {
          codedSize: { width: frame.width, height: frame.height },
          pixelFormat: "bgra",
          handle: { ioSurface: frame.ioSurface },
        },
      })
    } catch (err) {
      this.log(`sharedTexture import failed: ${err instanceof Error ? err.message : String(err)}`)
      addon.releaseIOSurface(frame.ioSurface)
      slot.sending = false
      return
    }
    void sharedTexture
      .sendSharedTexture({ frame: win.webContents.mainFrame, importedSharedTexture: imported }, id)
      .catch(() => {})
      .finally(() => {
        imported.release()
        addon.releaseIOSurface(frame.ioSurface)
        slot.sending = false
        if (!slot.destroyed && slot.pending) {
          const next = slot.pending
          slot.pending = null
          this.send(id, slot, next, addon, win)
        }
      })
  }
}
