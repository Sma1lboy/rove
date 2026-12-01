import type { RGBA } from "@opentui/core"
import { SPINNER_TICK_CYCLE } from "../panes/sidebar/row-view"
import { mixInk } from "./breathe"

export const SHIMMER_CELLS_PER_TICK = 2.4
export const SHIMMER_HALF_WIDTH = 5
const QUIET_CELLS = 24
export const SHIMMER_CREST = 0.65

const CYCLE_CELLS = Math.round(SPINNER_TICK_CYCLE * SHIMMER_CELLS_PER_TICK)

export function shimmerLoop(cells: number): number {
  let loop = cells + 2 * SHIMMER_HALF_WIDTH + QUIET_CELLS
  while (CYCLE_CELLS % loop !== 0 && loop < CYCLE_CELLS) loop++
  return loop
}

export function shimmerIntensity(index: number, cells: number, tick: number): number {
  const loop = shimmerLoop(cells)
  const centre = ((tick * SHIMMER_CELLS_PER_TICK) % loop) - SHIMMER_HALF_WIDTH
  const dist = Math.abs(index + 0.5 - centre)
  if (dist >= SHIMMER_HALF_WIDTH) return 0
  return 0.5 + 0.5 * Math.cos((Math.PI * dist) / SHIMMER_HALF_WIDTH)
}

export function shimmerInk(muted: RGBA, accent: RGBA, intensity: number): RGBA {
  if (intensity <= 0) return muted
  if (muted.intent !== "rgb" || accent.intent !== "rgb") return intensity >= SHIMMER_CREST ? accent : muted
  return mixInk(accent, muted, intensity)
}
