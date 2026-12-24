import { GLYPH_SETS, type GlyphSet } from "@sma1lboy/rove-core/lib/pure/display/glyphs.ts"
import { DEFAULT_GLYPH_SET, GLYPH_SET_KEY, normalizeGlyphSet } from "@sma1lboy/rove-core/state/prefs/glyph-set.ts"
import { useOptionalKV } from "../context/kv"

export function useGlyphs(): GlyphSet {
  return GLYPH_SETS[normalizeGlyphSet(useOptionalKV()?.get(GLYPH_SET_KEY, DEFAULT_GLYPH_SET))]
}
