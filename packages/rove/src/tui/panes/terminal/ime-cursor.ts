import type { CursorPos } from "./pty-types"

class PtyCoordinateRetention {
  private ptyIdentity: unknown = null
  private coordinate: CursorPos | null = null

  update(ptyIdentity: unknown, coordinate: CursorPos | null): CursorPos | null {
    if (ptyIdentity !== this.ptyIdentity) {
      this.ptyIdentity = ptyIdentity
      this.coordinate = null
    }
    if (ptyIdentity === null) {
      this.coordinate = null
      return null
    }
    if (coordinate) this.coordinate = { x: coordinate.x, y: coordinate.y }
    return this.coordinate
  }

  current(): CursorPos | null {
    return this.coordinate
  }
}

export class ImeCursorRetention extends PtyCoordinateRetention {}

export type ImeScreenAnchor = CursorPos

export class ImeScreenAnchorRetention extends PtyCoordinateRetention {}
