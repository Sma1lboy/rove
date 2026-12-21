import type { Tone as RailTone } from "../../rail/rail-glyphs.ts"
export const TONE = {
  accent: "text-primary",
  muted: "text-subtle-foreground",
  attention: "text-destructive",
  warning: "text-warning",
  info: "text-info",
  success: "text-success",
  added: "text-diff-added",
  removed: "text-diff-removed",
} as const

export type Tone = keyof typeof TONE

export const TONE_CLASS: Readonly<Record<RailTone, string>> = {
  accent: "text-primary",
  muted: "text-subtle-foreground",
  attention: "text-destructive",
  warning: "text-warning",
  success: "text-success",
  info: "text-primary",
  ink: "text-foreground",
}
