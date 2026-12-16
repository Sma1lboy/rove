export function wheelOwner(modes: {
  readonly alternateScreen: boolean
  readonly mouseTracking: boolean
  readonly shift: boolean
}): "app" | "local" {
  return modes.alternateScreen || (modes.mouseTracking && modes.shift) ? "app" : "local"
}

export function appWheel(
  modes: { readonly mouseTracking: boolean; readonly applicationCursorKeys: boolean },
  lines: number,
  col: number,
  row: number,
): string {
  const up = lines < 0
  const one = modes.mouseTracking
    ? `\x1b[<${up ? 64 : 65};${Math.max(1, col)};${Math.max(1, row)}M`
    : `\x1b${modes.applicationCursorKeys ? "O" : "["}${up ? "A" : "B"}`.repeat(3)
  return one.repeat(Math.abs(lines))
}

export function takeWholeLines(carry: number, delta: number): { lines: number; carry: number } {
  const total = (Math.sign(carry) === -Math.sign(delta) ? 0 : carry) + delta
  const lines = Math.trunc(total) || 0
  return { lines, carry: total - lines }
}

export interface WheelInput {
  readonly deltaY: number
  readonly deltaMode: number
  readonly wheelDeltaY?: number
}

export function wheelDelta(event: WheelInput, cellHeight: number, rows: number): number {
  const unit = event.deltaMode === 1 ? 1 : event.deltaMode === 2 ? Math.max(1, rows) : 1 / Math.max(1, cellHeight)
  return event.deltaY * unit
}

export function isWheelNotch(event: WheelInput): boolean {
  if (event.deltaMode !== 0) return true
  const legacy = Math.abs(event.wheelDeltaY ?? 0)
  return legacy > 0 && legacy % 120 === 0 && Math.abs(event.deltaY) * 2 > legacy
}

export function scrollStep(carry: number, delta: number): { readonly lines: number; readonly carry: number } {
  const total = carry + delta
  const lines = Math.sign(total) * Math.round(Math.abs(total)) || 0
  return { lines, carry: total - lines }
}

export function edgeCarry(carry: number, buffer: { readonly baseY: number; readonly viewportY: number }): number {
  if (carry > 0 && buffer.viewportY >= buffer.baseY) return 0
  if (carry < 0 && buffer.viewportY <= 0) return 0
  return carry
}

const GLIDE_TAU_MS = 55

export function glideStep(pending: number, dtMs: number): number {
  const part = pending * (1 - Math.exp(-Math.max(0, dtMs) / GLIDE_TAU_MS))
  return Math.abs(pending - part) < 0.02 ? pending : part
}

export interface CoastState {
  readonly sign: number
  readonly at: number
  readonly peak: number
  readonly last: number
  readonly falling: number
  readonly coasting: boolean
}

const COAST_GAP_MS = 120
const COAST_FALLING_EVENTS = 4
const COAST_PEAK_RATIO = 3
const COAST_FLOOR_PX = 3
const COAST_DITHER_PX = 1

export function coastStep(prev: CoastState | null, deltaPx: number, at: number): CoastState {
  const abs = Math.abs(deltaPx)
  const sign = Math.sign(deltaPx)
  if (!prev || at - prev.at > COAST_GAP_MS || sign !== prev.sign) {
    return { sign, at, peak: abs, last: abs, falling: 0, coasting: false }
  }
  const rising = abs > prev.last + COAST_DITHER_PX
  const falling = rising ? 0 : prev.falling + 1
  const peak = rising ? abs : prev.peak
  const coasting = abs < COAST_FLOOR_PX && falling >= COAST_FALLING_EVENTS && peak >= abs * COAST_PEAK_RATIO
  return { sign, at, peak, last: abs, falling, coasting }
}

export function linesFromBottom(buffer: { readonly baseY: number; readonly viewportY: number }): number {
  return Math.max(0, buffer.baseY - buffer.viewportY)
}

export function viewportAfterWrite(
  held: number | null,
  buffer: { readonly baseY: number; readonly viewportY: number },
): number | null {
  if (held === null || held <= 0) return null
  const target = Math.max(0, buffer.baseY - held)
  return target === buffer.viewportY ? null : target
}
