import { RGBA } from "@opentui/core"
import type { TextChunk } from "@opentui/core"
import type { Chunk } from "./sgr"

function toTextChunk(c: Chunk): TextChunk {
  const out: TextChunk = { __isChunk: true, text: c.text }
  if (c.fg) out.fg = RGBA.fromInts(c.fg[0], c.fg[1], c.fg[2])
  if (c.bg) out.bg = RGBA.fromInts(c.bg[0], c.bg[1], c.bg[2])
  if (c.attributes !== undefined) out.attributes = c.attributes
  return out
}

export function rowsToStyledText(rows: readonly (readonly Chunk[])[]): TextChunk[] {
  const chunks: TextChunk[] = []
  for (let i = 0; i < rows.length; i++) {
    if (i > 0) chunks.push({ __isChunk: true, text: "\n" })
    const row = rows[i]
    if (!row) continue
    for (const c of row) chunks.push(toTextChunk(c))
  }
  return chunks
}
