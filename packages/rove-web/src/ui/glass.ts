const BLUR = "border-hairline backdrop-blur-md backdrop-saturate-150 opaque:backdrop-filter-none"
const ELEVATION = "[box-shadow:inset_0_1px_0_color-mix(in_srgb,white_14%,transparent),var(--shadow-popover)]"
const TONE = {
  neutral:
    "border-[color-mix(in_srgb,var(--ink)_12%,transparent)] bg-[color-mix(in_srgb,var(--inset)_60%,transparent)] opaque:bg-secondary",
  faint:
    "border-[color-mix(in_srgb,var(--ink)_5%,transparent)] bg-[color-mix(in_srgb,var(--inset)_60%,transparent)] opaque:bg-secondary",
  on: "border-primary bg-[color-mix(in_srgb,var(--inset)_60%,transparent)] opaque:bg-secondary",
} as const

export const glassSurface = (tone: keyof typeof TONE): string => `${BLUR} ${TONE[tone]}`
export const glass = (tone: keyof typeof TONE = "neutral"): string => `${glassSurface(tone)} ${ELEVATION}`

export const SQUARE = "rounded-[12px]"
export const SQUARE_BAR = "rounded-[14px]"

export const PRESS =
  "transition-transform duration-120 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-none"

export const GLASS_HOVER = "enabled:hover:bg-[linear-gradient(var(--hover),var(--hover))]"
export const GLASS_HOVER_IN = "group-enabled/glass:group-hover/glass:bg-[linear-gradient(var(--hover),var(--hover))]"
