import type { RowStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"

export interface RowGlyphSet {
  readonly spinner: readonly string[]
  readonly idle: string
  readonly unseen: string
  readonly needsInput: string
  readonly attention: string
  readonly rateLimited?: string
}

export type RowTone = "accent" | "warning" | "error" | "muted"

export interface RowGlyph {
  readonly glyph: string
  readonly tone: RowTone
  readonly spinning: boolean
}

export function rowStatusTone(status: RowStatus | undefined): RowTone {
  switch (status?.kind) {
    case "busy":
    case "running":
    case "unseen":
      return "accent"
    case "needs-input":
      return "warning"
    case "attention":
      return status.reason === "rate_limited" && status.autoResumes ? "muted" : "error"
    default:
      return "muted"
  }
}

export function rowStatusGlyph(status: RowStatus | undefined, glyphs: RowGlyphSet, frame = 0): RowGlyph {
  const tone = rowStatusTone(status)
  switch (status?.kind) {
    case "busy":
    case "running":
      return { glyph: glyphs.spinner[frame % Math.max(1, glyphs.spinner.length)] ?? glyphs.idle, tone, spinning: true }
    case "needs-input":
      return { glyph: glyphs.needsInput, tone, spinning: false }
    case "attention":
      return {
        glyph:
          status.reason === "rate_limited" && status.autoResumes && glyphs.rateLimited
            ? glyphs.rateLimited
            : glyphs.attention,
        tone,
        spinning: false,
      }
    case "unseen":
      return { glyph: glyphs.unseen, tone, spinning: false }
    default:
      return { glyph: glyphs.idle, tone, spinning: false }
  }
}
