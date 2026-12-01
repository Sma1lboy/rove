import { RGBA } from "@opentui/core"
import { contrastRatioTriplet, ensureContrastInts, relativeLuminance } from "@sma1lboy/rove-core/theme/color-math.ts"

export const HOST_TEXT_MIN_CONTRAST = 4.5

export { contrastRatioTriplet, relativeLuminance }

export function contrastRatio(fg: RGBA, bg: RGBA): number {
  const [fr, fgG, fb] = fg.toInts()
  const [br, bgG, bb] = bg.toInts()
  return contrastRatioTriplet([fr, fgG, fb], [br, bgG, bb])
}

export function ensureContrast(fg: RGBA, bg: RGBA, minRatio: number = HOST_TEXT_MIN_CONTRAST): RGBA {
  const from = fg.toInts() as [number, number, number, number]
  const to = ensureContrastInts(from, bg.toInts() as [number, number, number, number], minRatio)
  return to === from ? fg : RGBA.fromInts(to[0], to[1], to[2], to[3])
}
