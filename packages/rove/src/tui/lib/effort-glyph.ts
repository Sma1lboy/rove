const FILLS = ["○", "◔", "◑", "◕", "●", "◉"] as const

export type EffortMark = {
  readonly glyph: string
  readonly fraction: number
}

export function effortMark(levels: readonly string[] | undefined, level: string | undefined): EffortMark | null {
  const index = levels && level ? levels.indexOf(level.trim()) : -1
  if (!levels || index < 0) return null
  const fraction = levels.length > 1 ? index / (levels.length - 1) : 1
  return { glyph: FILLS[Math.round(fraction * (FILLS.length - 1) - 1e-9)] ?? FILLS[0], fraction }
}

export function effortLabel(levels: readonly string[] | undefined, level: string): string {
  const mark = effortMark(levels, level)
  return mark ? `${mark.glyph} ${level}` : level
}
