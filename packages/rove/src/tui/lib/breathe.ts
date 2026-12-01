import { RGBA } from "@opentui/core"
import {
  type Oklch,
  inkAtHueInts,
  oklchCusp,
  toOklch as toOklchInts,
  turnHueInts,
} from "@sma1lboy/rove-core/theme/color-math.ts"

export { oklchCusp }

export const BREATH_TICKS = 30

const SPEED_MIN = 0.2
const SPEED_SWING = 14 / 15

const INK_FLOOR = 0.3

export function breathLevel(tick: number): number {
  return 0.5 - 0.5 * Math.cos((2 * Math.PI * tick) / BREATH_TICKS)
}

function breathPhase(tick: number): number {
  const wave = tick / 2 - (BREATH_TICKS / (4 * Math.PI)) * Math.sin((2 * Math.PI * tick) / BREATH_TICKS)
  return SPEED_MIN * tick + SPEED_SWING * wave
}

export function breathGlyph(frames: readonly string[], tick: number): string {
  const index = Math.floor(breathPhase(tick) + 1e-9) % frames.length
  return frames[index] ?? frames[0] ?? ""
}

export function mixInk(accent: RGBA, muted: RGBA, share: number): RGBA {
  if (accent.intent !== "rgb" || muted.intent !== "rgb") return accent
  const [ar, ag, ab, aa] = accent.toInts()
  const [mr, mg, mb] = muted.toInts()
  const mix = (a: number, m: number) => Math.round(m + (a - m) * share)
  return RGBA.fromInts(mix(ar, mr), mix(ag, mg), mix(ab, mb), aa)
}

export function breathColor(accent: RGBA, muted: RGBA, tick: number): RGBA {
  return mixInk(accent, muted, INK_FLOOR + (1 - INK_FLOOR) * breathLevel(tick))
}

const ints = (c: RGBA) => c.toInts() as [number, number, number, number]
const rgba = ([r, g, b, a]: readonly number[]) => RGBA.fromInts(r as number, g as number, b as number, a)

export const toOklch = (color: RGBA): Oklch => toOklchInts(ints(color))

export function turnHue(accent: RGBA, deg: number, lightness = 1, chroma = 1): RGBA {
  if (accent.intent !== "rgb") return accent
  return rgba(turnHueInts(ints(accent), deg, lightness, chroma))
}

export const inkAtHue = (deg: number, lightness: number, chroma: number, alpha = 255): RGBA =>
  rgba(inkAtHueInts(deg, lightness, chroma, alpha))
