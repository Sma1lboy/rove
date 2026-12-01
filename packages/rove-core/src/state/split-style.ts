export const SPLIT_STYLE_KEY = "appearance.splitStyle"

export const SPLIT_STYLES = ["box", "line", "rail", "rule"] as const
export type SplitStyle = (typeof SPLIT_STYLES)[number]

const DEFAULT_SPLIT_STYLE: SplitStyle = "line"

export function normalizeSplitStyle(value: unknown): SplitStyle {
  return SPLIT_STYLES.includes(value as SplitStyle) ? (value as SplitStyle) : DEFAULT_SPLIT_STYLE
}
