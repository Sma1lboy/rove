export const COLORBLIND_KEY = "appearance.colorblind"

export const COLORBLIND_MODES = ["off", "on"] as const
export type ColorblindMode = (typeof COLORBLIND_MODES)[number]

export const DEFAULT_COLORBLIND: ColorblindMode = "off"

export function normalizeColorblind(raw: unknown): ColorblindMode {
  return COLORBLIND_MODES.includes(raw as ColorblindMode) ? (raw as ColorblindMode) : DEFAULT_COLORBLIND
}
