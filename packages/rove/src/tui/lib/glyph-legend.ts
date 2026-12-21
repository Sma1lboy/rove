import type { GlyphSet } from "@sma1lboy/rove-core/lib/pure/display/glyphs.ts"

export type GlyphLegendGroup = "rows" | "inbox"

export type GlyphLegendMark = keyof GlyphSet

export type GlyphLegendTone = "primary" | "warning" | "error" | "success" | "textMuted"

type Placement = readonly [GlyphLegendGroup, GlyphLegendTone]

const PLACEMENT: Readonly<Record<GlyphLegendMark, Placement | null>> = {
  spinner: ["rows", "primary"],
  needsInput: ["rows", "warning"],
  attention: ["rows", "error"],
  unseen: ["rows", "primary"],
  idle: ["rows", "textMuted"],
  subagent: ["rows", "textMuted"],
  remote: ["rows", "textMuted"],
  done: ["inbox", "success"],
  rateLimited: ["inbox", "warning"],
  dead: ["inbox", "error"],
  routineFailed: ["inbox", "error"],
  running: null,
}

const GROUP_ORDER: readonly GlyphLegendGroup[] = ["rows", "inbox"]

export interface GlyphLegendRow {
  readonly mark: GlyphLegendMark
  readonly glyph: string
  readonly tone: GlyphLegendTone
}

export interface GlyphLegendSection {
  readonly group: GlyphLegendGroup
  readonly rows: readonly GlyphLegendRow[]
}

export function glyphLegendSections(glyphs: GlyphSet): GlyphLegendSection[] {
  const marks = Object.keys(PLACEMENT) as GlyphLegendMark[]
  return GROUP_ORDER.map((group) => ({
    group,
    rows: marks.flatMap((mark) => {
      const placement = PLACEMENT[mark]
      if (placement?.[0] !== group) return []
      const value = glyphs[mark]
      return [{ mark, glyph: typeof value === "string" ? value : (value[0] ?? ""), tone: placement[1] }]
    }),
  }))
}
