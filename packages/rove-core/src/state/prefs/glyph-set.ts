export const GLYPH_SET_KEY = "appearance.glyphSet"

export const GLYPH_SET_NAMES = ["braille", "starburst", "ascii"] as const
export type GlyphSetName = (typeof GLYPH_SET_NAMES)[number]

export const DEFAULT_GLYPH_SET: GlyphSetName = "braille"

export function normalizeGlyphSet(raw: unknown): GlyphSetName {
  return GLYPH_SET_NAMES.includes(raw as GlyphSetName) ? (raw as GlyphSetName) : DEFAULT_GLYPH_SET
}
