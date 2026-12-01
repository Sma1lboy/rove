const SWEEP_WIDTH = 8

const EIGHTHS = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"] as const

export function ratioBar(ratio: number, width = SWEEP_WIDTH): string {
  const cells = Math.min(1, Math.max(0, ratio)) * width
  let full = Math.floor(cells)
  let eighth = Math.round((cells - full) * 8)
  if (eighth === 8) {
    full += 1
    eighth = 0
  }
  const partial = full < width ? (EIGHTHS[eighth] ?? "") : ""
  return `${"█".repeat(full)}${partial}`.padEnd(width, "░")
}
